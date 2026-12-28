from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.auth import AuthenticatedUser, get_current_user
from app.main import app
from app.routes.assistant import reset_assistant_rate_limit
from app.supabase_client import get_supabase_admin
from tests.test_auth_and_families import FakeSupabase


def _build_client(fake: FakeSupabase, user: AuthenticatedUser) -> TestClient:
    reset_assistant_rate_limit()
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    return TestClient(app)


def test_contacts_endpoint_deduplicates_and_filters_without_emails():
    fake = FakeSupabase()
    fake.db["profiles"] = [
        {"id": "u1", "email": "u1@x.com", "username": "arjun", "full_name": "Arjun Sharma"},
        {"id": "u2", "email": "secret@x.com", "username": "priya", "full_name": "Priya Sharma"},
        {"id": "u3", "email": "karthik@x.com", "username": "karthik", "full_name": "Karthik Reddy"},
    ]
    fake.db["families"] = [
        {"id": "fam1", "name": "Sharma Family", "kind": "family"},
        {"id": "fam2", "name": "College Friends", "kind": "friends"},
    ]
    fake.db["family_members"] = [
        {"family_id": "fam1", "user_id": "u1"},
        {"family_id": "fam1", "user_id": "u2"},
        {"family_id": "fam2", "user_id": "u1"},
        {"family_id": "fam2", "user_id": "u2"},
        {"family_id": "fam2", "user_id": "u3"},
    ]
    fake.db["conversations"] = []
    fake.db["conversation_participants"] = []

    client = _build_client(fake, AuthenticatedUser(id="u1", email="u1@x.com", full_name="Arjun Sharma"))
    try:
        res = client.get("/api/profiles/contacts")
        assert res.status_code == 200
        data = res.json()
        assert len(data) == 2  # u2 deduplicated across fam1 and fam2
        priya = next(c for c in data if c["id"] == "u2")
        assert "email" not in priya
        assert len(priya["groups"]) == 2

        filtered = client.get("/api/profiles/contacts?q=karthik")
        assert filtered.status_code == 200
        assert [c["id"] for c in filtered.json()] == ["u3"]
    finally:
        app.dependency_overrides.clear()


def test_assistant_family_free_general_and_audience_selection():
    fake = FakeSupabase()
    fake.db["families"] = [
        {"id": "fam1", "name": "Sharma Family", "kind": "family"},
        {"id": "fam2", "name": "College Friends", "kind": "friends"},
    ]
    fake.db["family_members"] = [
        {"family_id": "fam1", "user_id": "u1"},
        {"family_id": "fam1", "user_id": "u2"},
        {"family_id": "fam2", "user_id": "u1"},
    ]

    client = _build_client(fake, AuthenticatedUser(id="u1", email="u1@x.com", full_name="Arjun"))
    try:
        # 1. Creating a game without choosing a group asks who to play with
        quiz_res = client.post("/api/v1/assistant/chat", json={"question": "Create a family quiz"})
        assert quiz_res.status_code == 200
        body = quiz_res.json()
        assert body["audience_selection_required"] is True
        assert body["clarification_required"] is True
        assert len(body["audience_options"]) == 2

        # 2. General question works immediately with no family_id
        with patch(
            "app.services.assistant.agent_orchestrator.call_sarvam_chat",
            new=AsyncMock(return_value=("Try a fun trivia night or storytelling circle!", "sarvam-test")),
        ):
            gen_res = client.post(
                "/api/v1/assistant/chat",
                json={"question": "What are good rainy day ideas?"},
            )
            assert gen_res.status_code == 200
            gen_body = gen_res.json()
            assert gen_body["audience_selection_required"] is False
            assert "trivia" in gen_body["reply"].lower()
    finally:
        app.dependency_overrides.clear()


def test_message_reply_and_reactions_toggle():
    fake = FakeSupabase()
    fake.db["profiles"] = [
        {"id": "u1", "full_name": "Arjun", "username": "arjun"},
        {"id": "u2", "full_name": "Priya", "username": "priya"},
    ]
    fake.db["conversations"] = [
        {"id": "c1", "kind": "direct", "title": "Priya", "created_by": "u1", "updated_at": "2026-12-28T00:00:00Z"}
    ]
    fake.db["conversation_participants"] = [
        {"conversation_id": "c1", "user_id": "u1", "last_read_at": "2026-12-28T00:00:00Z"},
        {"conversation_id": "c1", "user_id": "u2", "last_read_at": "2026-12-28T00:00:00Z"},
    ]
    fake.db["messages"] = []

    client = _build_client(fake, AuthenticatedUser(id="u1", email="u1@x.com", full_name="Arjun"))
    try:
        m1 = client.post("/api/v1/conversations/c1/messages", json={"content": "Dinner at 8?"})
        assert m1.status_code == 201
        m1_id = m1.json()["id"]

        m2 = client.post(
            "/api/v1/conversations/c1/messages",
            json={"content": "Sounds great!", "reply_to_message_id": m1_id},
        )
        assert m2.status_code == 201
        assert m2.json()["reply_to"]["content"] == "Dinner at 8?"

        r_add = client.post(f"/api/v1/conversations/c1/messages/{m1_id}/reactions", json={"emoji": "❤️"})
        assert r_add.status_code == 200
        assert r_add.json()["reactions"]["❤️"] == ["u1"]

        r_rem = client.post(f"/api/v1/conversations/c1/messages/{m1_id}/reactions", json={"emoji": "❤️"})
        assert r_rem.status_code == 200
        assert "❤️" not in r_rem.json()["reactions"]
    finally:
        app.dependency_overrides.clear()


def test_activity_maybe_rsvp_and_game_rematch():
    fake = FakeSupabase()
    fake.db["profiles"] = [
        {"id": "u1", "full_name": "Arjun", "username": "arjun"},
        {"id": "u2", "full_name": "Priya", "username": "priya"},
    ]
    fake.db["families"] = [{"id": "fam1", "name": "Sharmas", "kind": "family"}]
    fake.db["family_members"] = [
        {"family_id": "fam1", "user_id": "u1", "role": "owner"},
        {"family_id": "fam1", "user_id": "u2", "role": "member"},
    ]
    fake.db["family_activities"] = [
        {
            "id": "a1",
            "family_id": "fam1",
            "title": "Sunday Picnic",
            "description": "",
            "category": "picnic",
            "activity_date": "2027-01-10",
            "status": "proposed",
            "participation_policy": "open",
            "created_by": "u2",
        }
    ]
    fake.db["family_activity_participants"] = []
    fake.db["family_tasks"] = []
    fake.db["game_sessions"] = [
        {
            "id": "g1",
            "family_id": "fam1",
            "created_by": "u1",
            "title": "Family Quiz",
            "description": "Fun quiz",
            "game_type": "who_knows_best",
            "category": "bonding_game",
            "difficulty": "easy",
            "total_rounds": 1,
            "min_players": 2,
            "current_round": 1,
            "round_phase": "completed",
            "status": "completed",
            "instructions": ["Answer quickly"],
            "rules": ["Have fun"],
        }
    ]
    fake.db["game_session_players"] = [
        {"session_id": "g1", "user_id": "u1", "status": "joined", "is_ready": True},
        {"session_id": "g1", "user_id": "u2", "status": "joined", "is_ready": True},
    ]
    fake.db["game_questions"] = [
        {
            "id": "q1",
            "session_id": "g1",
            "round_number": 1,
            "prompt": "Who wakes up earliest?",
            "options": ["Arjun", "Priya"],
            "correct_option_index": 0,
            "explanation": "Early bird!",
            "points": 100,
        }
    ]
    fake.db["game_scores"] = []
    fake.db["game_answers"] = []

    client = _build_client(fake, AuthenticatedUser(id="u1", email="u1@x.com", full_name="Arjun"))
    try:
        rsvp = client.patch("/api/v1/activities/a1/participants/me", json={"rsvp_status": "maybe"})
        assert rsvp.status_code == 200
        me = next(p for p in rsvp.json()["participants"] if p["user_id"] == "u1")
        assert me["rsvp_status"] == "maybe"

        rematch = client.post("/api/v1/games/g1/rematch")
        assert rematch.status_code == 201
        new_game = rematch.json()
        assert new_game["id"] != "g1"
        assert new_game["status"] == "lobby"
        assert new_game["title"] == "Family Quiz"
        assert len(new_game["players"]) == 2
        assert new_game["total_rounds"] == 1
    finally:
        app.dependency_overrides.clear()
