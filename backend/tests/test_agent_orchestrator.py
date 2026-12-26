import json
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.routes.assistant import reset_assistant_rate_limit
from app.schemas_catchup import AssistantHistoryTurn
from app.services.assistant.intent_classifier import classify_intent
from app.services.sarvam import SarvamTimeoutError
from app.supabase_client import get_supabase_admin
from tests.test_activities import ActivitiesFakeSupabase, _auth

client = TestClient(app)


def test_intent_classifier_all_intents_typos_and_followups() -> None:
    assert classify_intent("What happened yestrday?").intent == "catchup"
    assert classify_intent("Let's play something.").intent == "game"

    act = classify_intent("Create something for five people.")
    assert act.intent == "activity"
    assert act.requested_group_size == 5
    assert act.clarification_required is False

    assert classify_intent("Everyone is bored.").intent == "activity"
    assert classify_intent("Tell us a stroy about our group.").intent == "storytelling"
    assert classify_intent("Propose a best task.").intent == "task"
    assert classify_intent("Coordinate availability for everyone.").intent == "group_coordination"

    history = [AssistantHistoryTurn(question="Tell us a story.", reply="Once upon a time...")]
    assert classify_intent("Continue that stroy.", history=history).intent == "storytelling"
    assert classify_intent("Make it more interesting.", history=history).intent == "followup"

    vague = classify_intent("hi")
    assert vague.intent == "general_conversation"
    assert vague.clarification_required is True
    assert vague.clarification_question is not None


def test_orchestrator_dm_isolation_friends_context_and_errors() -> None:
    reset_assistant_rate_limit()
    fake = ActivitiesFakeSupabase()
    fake.db["families"][0]["kind"] = "friends"
    fake.db["conversations"].extend(
        [
            {"id": "conv-shared", "family_id": "fam-1", "title": "Friends Group", "kind": "group"},
            {"id": "conv-private-dm", "family_id": "fam-1", "title": "Private DM", "kind": "direct"},
        ]
    )
    fake.db["conversation_participants"].extend(
        [
            {"conversation_id": "conv-shared", "user_id": "user-1"},
            {"conversation_id": "conv-shared", "user_id": "user-2"},
            # user-1 is NOT in conv-private-dm
            {"conversation_id": "conv-private-dm", "user_id": "user-2"},
        ]
    )
    fake.db["messages"].extend(
        [
            {
                "id": "msg-shared-1",
                "conversation_id": "conv-shared",
                "sender_id": "user-2",
                "content": "Let's play trivia tonight!",
                "created_at": "2026-12-25T18:00:00Z",
            },
            {
                "id": "msg-secret-dm",
                "conversation_id": "conv-private-dm",
                "sender_id": "user-2",
                "content": "TOP_SECRET_DM_NEVER_LEAK",
                "created_at": "2026-12-25T18:05:00Z",
            },
        ]
    )

    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # 1. Unauthorized non-member rejected
        assert (
            client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-outsider"),
                json={"family_id": "fam-1", "question": "Let's play something"},
            ).status_code
            == 403
        )

        # 2. Ambiguous prompt returns clarification without calling Sarvam
        res_vague = client.post(
            "/api/v1/assistant/chat",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "question": "hi"},
        )
        assert res_vague.status_code == 200
        assert res_vague.json()["clarification_required"] is True
        assert res_vague.json()["intent"] == "general_conversation"

        # 3. Friends context & DM isolation verified (game intent routes to games_ai)
        ai_payload = json.dumps(
            {
                "title": "Who Knows Friends Best?",
                "description": "Quick trivia round!",
                "instructions": ["Join lobby"],
                "rules": ["Have fun"],
                "questions": [
                    {
                        "round_number": 1,
                        "prompt": "Who suggested trivia?",
                        "options": ["Arjun", "Rajesh"],
                        "correct_option_index": 0,
                        "explanation": "Arjun suggested trivia tonight.",
                        "points": 100,
                    }
                ],
            }
        )
        with patch(
            "app.services.games_ai.call_sarvam_chat",
            new=AsyncMock(return_value=(ai_payload, "sarvam-105b-conversations")),
        ) as mock_sarvam:
            res_game = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "Let's play something."},
            )
        assert res_game.status_code == 200
        body = res_game.json()
        assert body["intent"] == "game"
        assert body["experience_type"] == "game"
        assert body["game_proposal"]["title"] == "Who Knows Friends Best?"
        assert body["execution_status"] == "proposal_ready"
        assert len(fake.db["game_sessions"]) == 0
        sent_user_prompt = mock_sarvam.call_args.args[0][1]["content"]
        assert "TOP_SECRET_DM_NEVER_LEAK" not in sent_user_prompt
        assert "friends" in sent_user_prompt

        # 4. Sarvam timeout returns 504 cleanly
        with patch(
            "app.services.catchup.call_sarvam_chat",
            new=AsyncMock(side_effect=SarvamTimeoutError("timeout")),
        ):
            res_to = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "What happened yesterday?"},
            )
        assert res_to.status_code == 504
    finally:
        app.dependency_overrides.clear()
