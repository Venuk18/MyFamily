import json
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.supabase_client import get_supabase_admin
from tests.test_activities import ActivitiesFakeSupabase, _auth

client = TestClient(app)


def test_ai_game_generation_isolation_and_no_db_write() -> None:
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # Unauthenticated rejected
        assert client.post("/api/v1/games/generate", json={"family_id": "fam-1"}).status_code == 401
        # Non-member rejected
        assert (
            client.post("/api/v1/games/generate", headers=_auth("token-outsider"), json={"family_id": "fam-1"}).status_code
            == 403
        )

        sarvam_game = json.dumps(
            {
                "title": "Who Knows the Sharmas Best?",
                "description": "Fun family trivia!",
                "instructions": ["Join lobby", "Pick an answer"],
                "rules": ["One guess per round"],
                "questions": [
                    {
                        "round_number": 1,
                        "prompt": "Who loves filter coffee most?",
                        "options": ["Rajesh", "Arjun", "Priya"],
                        "correct_option_index": 0,
                        "explanation": "Rajesh always makes morning filter coffee.",
                        "points": 100,
                    },
                    {
                        "round_number": 2,
                        "prompt": "Where did we go in 2019?",
                        "options": ["Goa", "Coorg", "Ooty"],
                        "correct_option_index": 0,
                        "explanation": "Our 2019 beach trip was Goa!",
                        "points": 100,
                    },
                ],
            }
        )
        with patch(
            "app.services.games_ai.call_sarvam_chat",
            new=AsyncMock(return_value=(sarvam_game, "sarvam-105b-conversations")),
        ):
            res = client.post(
                "/api/v1/games/generate",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "category": "bonding_game", "difficulty": "easy", "rounds": 2},
            )
        assert res.status_code == 200
        body = res.json()
        assert body["title"] == "Who Knows the Sharmas Best?"
        assert len(body["questions"]) == 2
        assert len(fake.db["game_sessions"]) == 0
    finally:
        app.dependency_overrides.clear()


def test_multiplayer_game_full_lifecycle_scoring_and_security() -> None:
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        questions = [
            {
                "round_number": 1,
                "prompt": "Favorite family Sunday meal?",
                "options": ["Dosa", "Biryani", "Pasta"],
                "correct_option_index": 1,
                "explanation": "Biryani is everyone's Sunday favorite.",
                "points": 100,
            },
            {
                "round_number": 2,
                "prompt": "Who wakes up earliest?",
                "options": ["Rajesh", "Arjun"],
                "correct_option_index": 0,
                "explanation": "Rajesh is up at 6 AM.",
                "points": 150,
            },
        ]

        # Cross-family invite rejected
        bad_inv = client.post(
            "/api/v1/games",
            headers=_auth("token-owner"),
            json={
                "family_id": "fam-1",
                "title": "Who Knows Best?",
                "questions": questions,
                "invited_user_ids": ["user-3"],
            },
        )
        assert bad_inv.status_code == 400

        # Create game lobby with idempotency
        create_payload = {
            "family_id": "fam-1",
            "title": "Who Knows the Sharmas Best?",
            "description": "Test round",
            "category": "bonding_game",
            "difficulty": "easy",
            "instructions": ["Answer each question"],
            "rules": ["Have fun"],
            "questions": questions,
            "invited_user_ids": ["user-2"],
            "min_players": 2,
            "idempotency_key": "game-idem-1",
        }
        c1 = client.post("/api/v1/games", headers=_auth("token-owner"), json=create_payload)
        c2 = client.post("/api/v1/games", headers=_auth("token-owner"), json=create_payload)
        assert c1.status_code == 201 and c2.status_code == 201
        assert c1.json()["id"] == c2.json()["id"]
        sid = c1.json()["id"]

        # Outsider cannot view game
        assert client.get(f"/api/v1/games/{sid}", headers=_auth("token-outsider")).status_code == 403

        # Cannot start before min_players (2) join
        assert client.post(f"/api/v1/games/{sid}/start", headers=_auth("token-owner")).status_code == 400

        # Invited member joins and toggles readiness
        j_res = client.post(
            f"/api/v1/games/{sid}/respond",
            headers=_auth("token-member"),
            json={"action": "join", "is_ready": True},
        )
        assert j_res.status_code == 200
        assert any(p["user_id"] == "user-2" and p["status"] == "joined" for p in j_res.json()["players"])

        # Non-host cannot start
        assert client.post(f"/api/v1/games/{sid}/start", headers=_auth("token-member")).status_code == 403

        # Host starts round 1
        start_res = client.post(f"/api/v1/games/{sid}/start", headers=_auth("token-owner"))
        assert start_res.status_code == 200
        assert start_res.json()["status"] == "active"
        assert start_res.json()["round_phase"] == "question"
        q1 = start_res.json()["current_question"]
        # Correct answer MUST be hidden during question phase
        assert q1["correct_option_index"] is None

        # Owner submits correct answer (index 1 -> 100 pts), Member submits wrong answer (index 0 -> 0 pts)
        a1 = client.post(
            f"/api/v1/games/{sid}/answer",
            headers=_auth("token-owner"),
            json={"question_id": q1["id"], "selected_option_index": 1},
        )
        assert a1.status_code == 200
        # Duplicate answer rejected
        dup = client.post(
            f"/api/v1/games/{sid}/answer",
            headers=_auth("token-owner"),
            json={"question_id": q1["id"], "selected_option_index": 0},
        )
        assert dup.status_code == 409

        a2 = client.post(
            f"/api/v1/games/{sid}/answer",
            headers=_auth("token-member"),
            json={"question_id": q1["id"], "selected_option_index": 0},
        )
        assert a2.status_code == 200

        # Reveal round 1
        rev1 = client.post(f"/api/v1/games/{sid}/reveal", headers=_auth("token-owner"))
        assert rev1.status_code == 200
        assert rev1.json()["round_phase"] == "reveal"
        assert rev1.json()["current_question"]["correct_option_index"] == 1
        assert len(rev1.json()["round_answers"]) == 2
        lb = {s["user_id"]: s for s in rev1.json()["leaderboard"]}
        assert lb["user-1"]["score"] == 100
        assert lb["user-2"]["score"] == 0

        # Advance to round 2
        nxt1 = client.post(f"/api/v1/games/{sid}/next", headers=_auth("token-owner"))
        assert nxt1.status_code == 200
        assert nxt1.json()["current_round"] == 2
        q2 = nxt1.json()["current_question"]
        assert q2["correct_option_index"] is None

        # Both answer round 2 correctly (index 0 -> 150 pts)
        assert (
            client.post(
                f"/api/v1/games/{sid}/answer",
                headers=_auth("token-owner"),
                json={"question_id": q2["id"], "selected_option_index": 0},
            ).status_code
            == 200
        )
        assert (
            client.post(
                f"/api/v1/games/{sid}/answer",
                headers=_auth("token-member"),
                json={"question_id": q2["id"], "selected_option_index": 0},
            ).status_code
            == 200
        )

        # Reveal & complete
        assert client.post(f"/api/v1/games/{sid}/reveal", headers=_auth("token-owner")).status_code == 200
        done = client.post(f"/api/v1/games/{sid}/next", headers=_auth("token-owner"))
        assert done.status_code == 200
        assert done.json()["status"] == "completed"
        assert done.json()["winners"][0]["user_id"] == "user-1"
        assert done.json()["winners"][0]["score"] == 250

        # Refresh / reconnect via GET returns full completed state
        reconn = client.get(f"/api/v1/games/{sid}", headers=_auth("token-member"))
        assert reconn.status_code == 200
        assert reconn.json()["status"] == "completed"
        assert reconn.json()["winners"][0]["score"] == 250
    finally:
        app.dependency_overrides.clear()


def test_multi_mechanic_voting_creative_pause_leave_and_anti_repetition() -> None:
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # 1. Anti-repetition & multi-mechanic generation
        second_game_json = json.dumps(
            {
                "title": "Family Pitch-Off",
                "description": "Vote on wild ideas and pitch creative answers.",
                "game_type": "voting_party",
                "estimated_duration_minutes": 10,
                "max_participants": 6,
                "participation_modes": ["remote", "in_person"],
                "objective": "Win votes and pitch the funniest ideas.",
                "winning_conditions": "Highest total points after 2 rounds.",
                "scoring_model": "100 pts per creative submission + majority vote bonus.",
                "materials": [],
                "host_personality": "funny",
                "instructions": ["Vote or pitch your best idea."],
                "rules": ["Keep it playful."],
                "questions": [
                    {
                        "round_number": 1,
                        "prompt": "Which weekend destination should win?",
                        "response_type": "voting",
                        "options": ["Coorg", "Goa", "Ooty"],
                        "explanation": "Majority vote wins bonus points!",
                        "points": 100,
                        "time_limit_seconds": 30,
                    },
                    {
                        "round_number": 2,
                        "prompt": "Pitch a 5-word slogan for our next reunion.",
                        "response_type": "creative_response",
                        "options": [],
                        "explanation": "Every creative pitch earns points!",
                        "points": 120,
                        "time_limit_seconds": 45,
                    },
                ],
            }
        )
        with patch(
            "app.services.games_ai.call_sarvam_chat",
            new=AsyncMock(return_value=(second_game_json, "sarvam-105b-conversations")),
        ):
            gen_res = client.post(
                "/api/v1/games/generate",
                headers=_auth("token-owner"),
                json={
                    "family_id": "fam-1",
                    "category": "party_game",
                    "difficulty": "easy",
                    "rounds": 2,
                    "avoid_titles": ["Old Game"],
                    "require_different_mechanic": True,
                    "host_personality": "funny",
                },
            )
        assert gen_res.status_code == 200
        preview = gen_res.json()
        assert preview["game_type"] == "voting_party"

        # 2. Create lobby, test leave & rejoin
        create_res = client.post(
            "/api/v1/games",
            headers=_auth("token-owner"),
            json={
                "family_id": "fam-1",
                "title": preview["title"],
                "description": preview["description"],
                "category": "party_game",
                "game_type": preview["game_type"],
                "difficulty": "easy",
                "host_personality": "funny",
                "instructions": preview["instructions"],
                "rules": preview["rules"],
                "questions": preview["questions"],
                "invited_user_ids": ["user-2"],
                "min_players": 2,
            },
        )
        assert create_res.status_code == 201
        sid = create_res.json()["id"]
        assert create_res.json()["session_code"]

        # Member joins then leaves lobby, then rejoins
        assert client.post(f"/api/v1/games/{sid}/respond", headers=_auth("token-member"), json={"action": "join"}).status_code == 200
        leave_res = client.post(f"/api/v1/games/{sid}/leave", headers=_auth("token-member"))
        assert leave_res.status_code == 200
        assert len([p for p in leave_res.json()["players"] if p["status"] == "joined"]) == 1
        assert client.post(f"/api/v1/games/{sid}/respond", headers=_auth("token-member"), json={"action": "join"}).status_code == 200

        # Start & pause/resume
        assert client.post(f"/api/v1/games/{sid}/start", headers=_auth("token-owner")).status_code == 200
        paused_res = client.post(f"/api/v1/games/{sid}/pause", headers=_auth("token-owner"), json={"paused": True})
        assert paused_res.status_code == 200
        assert paused_res.json()["is_paused"] is True
        resumed_res = client.post(f"/api/v1/games/{sid}/pause", headers=_auth("token-owner"), json={"paused": False})
        assert resumed_res.status_code == 200
        assert resumed_res.json()["is_paused"] is False

        # Round 1: voting (both vote option 0 -> majority wins points)
        q1 = resumed_res.json()["current_question"]
        assert client.post(
            f"/api/v1/games/{sid}/answer",
            headers=_auth("token-owner"),
            json={"question_id": q1["id"], "selected_option_index": 0},
        ).status_code == 200
        assert client.post(
            f"/api/v1/games/{sid}/answer",
            headers=_auth("token-member"),
            json={"question_id": q1["id"], "selected_option_index": 0},
        ).status_code == 200
        rev1 = client.post(f"/api/v1/games/{sid}/reveal", headers=_auth("token-owner"))
        assert rev1.status_code == 200
        assert all(a["points_awarded"] == 50 for a in rev1.json()["round_answers"])

        # Round 2: creative_response (text submission)
        nxt = client.post(f"/api/v1/games/{sid}/next", headers=_auth("token-owner"))
        q2 = nxt.json()["current_question"]
        assert client.post(
            f"/api/v1/games/{sid}/answer",
            headers=_auth("token-owner"),
            json={"question_id": q2["id"], "response_text": "Laughter, Chai, and Memories!"},
        ).status_code == 200
        assert client.post(
            f"/api/v1/games/{sid}/answer",
            headers=_auth("token-member"),
            json={"question_id": q2["id"], "response_text": "Together Across Every Mile!"},
        ).status_code == 200
        rev2 = client.post(f"/api/v1/games/{sid}/reveal", headers=_auth("token-owner"))
        assert rev2.status_code == 200
        assert all(a["points_awarded"] == 120 for a in rev2.json()["round_answers"])
    finally:
        app.dependency_overrides.clear()
