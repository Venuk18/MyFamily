import json
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.routes.assistant import reset_assistant_rate_limit
from app.services.assistant.experience_executor import reset_proposal_store
from app.supabase_client import get_supabase_admin
from tests.test_activities import ActivitiesFakeSupabase, _auth

client = TestClient(app)


def test_game_preview_modify_confirm_idempotency_and_ownership() -> None:
    reset_assistant_rate_limit()
    reset_proposal_store()
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        game_json_5 = json.dumps(
            {
                "title": "Who Knows the Sharmas Best?",
                "description": "Fun trivia",
                "instructions": ["Join"],
                "rules": ["Be kind"],
                "questions": [
                    {
                        "round_number": i,
                        "prompt": f"Question {i}?",
                        "options": ["A", "B"],
                        "correct_option_index": 0,
                        "explanation": "A",
                        "points": 100,
                    }
                    for i in range(1, 6)
                ],
            }
        )
        with patch(
            "app.services.games_ai.call_sarvam_chat",
            new=AsyncMock(return_value=(game_json_5, "sarvam-105b-conversations")),
        ):
            r1 = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "Everyone is bored. Create a game."},
            )
        assert r1.status_code == 200
        d1 = r1.json()
        pid1 = d1["proposal_id"]
        assert pid1 is not None
        assert d1["execution_status"] == "proposal_ready"
        assert len(d1["game_proposal"]["questions"]) == 5
        assert len(fake.db["game_sessions"]) == 0

        # Modify proposal via multi-turn follow-up ("Make it 7 rounds.")
        game_json_7 = json.dumps(
            {
                "title": "Who Knows the Sharmas Best?",
                "description": "Extended trivia",
                "instructions": ["Join"],
                "rules": ["Be kind"],
                "questions": [
                    {
                        "round_number": i,
                        "prompt": f"Question {i}?",
                        "options": ["A", "B"],
                        "correct_option_index": 0,
                        "explanation": "A",
                        "points": 100,
                    }
                    for i in range(1, 8)
                ],
            }
        )
        with patch(
            "app.services.games_ai.call_sarvam_chat",
            new=AsyncMock(return_value=(game_json_7, "sarvam-105b-conversations")),
        ):
            r2 = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "Make it 7 rounds.", "proposal_id": pid1},
            )
        assert r2.status_code == 200
        pid2 = r2.json()["proposal_id"]
        assert len(r2.json()["game_proposal"]["questions"]) == 7

        # Unauthorized user cannot execute user-1's proposal
        unauth_exec = client.post(
            "/api/v1/assistant/execute",
            headers=_auth("token-member"),
            json={"proposal_id": pid2},
        )
        assert unauth_exec.status_code == 403

        # Confirm via multi-turn "Create it."
        r3 = client.post(
            "/api/v1/assistant/chat",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "question": "Create it.", "proposal_id": pid2},
        )
        assert r3.status_code == 200
        d3 = r3.json()
        assert d3["execution_status"] == "executed"
        assert d3["navigation_target"].startswith("/games/")
        assert len(fake.db["game_sessions"]) == 1

        # Duplicate confirmation via /execute returns same session idempotently
        r4 = client.post(
            "/api/v1/assistant/execute",
            headers=_auth("token-owner"),
            json={"proposal_id": pid2},
        )
        assert r4.status_code == 200
        assert r4.json()["navigation_target"] == d3["navigation_target"]
        assert len(fake.db["game_sessions"]) == 1
    finally:
        app.dependency_overrides.clear()


def test_collaborative_storytelling_and_authorization() -> None:
    reset_assistant_rate_limit()
    reset_proposal_store()
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        story_json = json.dumps(
            {
                "title": "The Lantern of Coorg",
                "premise": "A fictional mystery in a misty coffee estate.",
                "genre": "mystery",
                "tone": "warm",
                "content": "Once upon a rainy evening, a glowing brass lantern appeared on the porch.",
                "twist_prompt": "Who left the lantern there?",
            }
        )
        with patch(
            "app.services.assistant.story_service.call_sarvam_chat",
            new=AsyncMock(return_value=(story_json, "sarvam-105b-conversations")),
        ):
            r_draft = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "Tell us a story about a misty estate."},
            )
        assert r_draft.status_code == 200
        draft = r_draft.json()
        assert draft["story_proposal"]["is_fictional"] is True
        pid = draft["proposal_id"]
        assert len(fake.db["family_stories"]) == 0

        # Confirm saving story
        exec_res = client.post(
            "/api/v1/assistant/execute",
            headers=_auth("token-owner"),
            json={"proposal_id": pid},
        )
        assert exec_res.status_code == 200
        story_id = exec_res.json()["created_id"]
        assert len(fake.db["family_stories"]) == 1

        # Member contributes Chapter 2 with AI continuation for Chapter 3
        cont_json = json.dumps(
            {
                "title": "The Lantern of Coorg",
                "premise": "A fictional mystery in a misty coffee estate.",
                "genre": "mystery",
                "tone": "warm",
                "content": "Inside the lantern was a tiny brass key pointing toward the old treehouse.",
                "twist_prompt": "What does the key unlock?",
            }
        )
        with patch(
            "app.services.assistant.story_service.call_sarvam_chat",
            new=AsyncMock(return_value=(cont_json, "sarvam-105b-conversations")),
        ):
            c_res = client.post(
                f"/api/v1/assistant/stories/{story_id}/contribute",
                headers=_auth("token-member"),
                json={"content": "Arjun's fictional detective character opened the lantern latch!", "generate_ai_continuation": True},
            )
        assert c_res.status_code == 200
        assert len(c_res.json()["chapters"]) == 3

        # Outsider cannot view or contribute to fam-1 stories
        assert client.get("/api/v1/assistant/stories?family_id=fam-1", headers=_auth("token-outsider")).status_code == 403
        assert (
            client.post(
                f"/api/v1/assistant/stories/{story_id}/contribute",
                headers=_auth("token-outsider"),
                json={"content": "Unauthorized twist"},
            ).status_code
            == 403
        )
    finally:
        app.dependency_overrides.clear()


def test_invalid_ai_game_output_returns_502_without_db_write() -> None:
    reset_assistant_rate_limit()
    reset_proposal_store()
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        bad_game = json.dumps({"title": "Empty", "questions": []})
        with patch(
            "app.services.games_ai.call_sarvam_chat",
            new=AsyncMock(return_value=(bad_game, "sarvam-105b-conversations")),
        ):
            res = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "Create a game."},
            )
        assert res.status_code == 502
        assert len(fake.db["game_sessions"]) == 0
    finally:
        app.dependency_overrides.clear()


def test_another_game_modification_and_persistent_proposal() -> None:
    reset_assistant_rate_limit()
    reset_proposal_store()
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        g1 = json.dumps(
            {
                "title": "Trivia Night",
                "description": "Quick trivia",
                "game_type": "trivia",
                "instructions": ["Pick an answer"],
                "rules": ["Be quick"],
                "questions": [
                    {
                        "round_number": 1,
                        "prompt": "Q1?",
                        "response_type": "multiple_choice",
                        "options": ["A", "B"],
                        "correct_option_index": 0,
                        "explanation": "A",
                        "points": 100,
                    }
                ],
            }
        )
        g2 = json.dumps(
            {
                "title": "Story Chain",
                "description": "Build a funny story together",
                "game_type": "creative_challenge",
                "instructions": ["Add a sentence"],
                "rules": ["Keep it fun"],
                "questions": [
                    {
                        "round_number": 1,
                        "prompt": "Start a funny trip story!",
                        "response_type": "creative_response",
                        "options": [],
                        "explanation": "Great start!",
                        "points": 100,
                    }
                ],
            }
        )
        with patch(
            "app.services.games_ai.call_sarvam_chat",
            new=AsyncMock(side_effect=[(g1, "sarvam-105b-conversations"), (g2, "sarvam-105b-conversations")]),
        ):
            r1 = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "Let's play a game"},
            )
            assert r1.status_code == 200
            pid1 = r1.json()["proposal_id"]
            assert len(fake.db["assistant_proposals"]) == 1

            r2 = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "Another game.", "proposal_id": pid1},
            )
            assert r2.status_code == 200
            assert r2.json()["game_proposal"]["title"] == "Story Chain"
            assert r2.json()["game_proposal"]["game_type"] == "creative_challenge"
            assert len(fake.db["assistant_proposals"]) == 2
    finally:
        app.dependency_overrides.clear()
