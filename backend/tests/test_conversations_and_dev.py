import json
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
from pytest import MonkeyPatch

from app.config import get_settings
from app.main import app
from app.supabase_client import get_supabase_admin
from tests.test_auth_and_families import FakeQuery, FakeSupabase

client = TestClient(app)


class MessagingFakeSupabase(FakeSupabase):
    def __init__(self) -> None:
        super().__init__()
        self.db["conversations"] = []
        self.db["conversation_participants"] = []
        self.db["messages"] = []
        self.db["family_activities"] = []
        self.db["family_activity_participants"] = []
        self.db["family_tasks"] = []
        self.db["family_notifications"] = []
        self.db["game_sessions"] = []
        self.db["game_session_players"] = []
        self.db["game_questions"] = []
        self.db["game_answers"] = []
        self.db["game_scores"] = []
        self.db["family_stories"] = []
        self.db["family_story_chapters"] = []
        self.db["member_experience_preferences"] = []
        self.db["proactive_suggestion_events"] = []
        self.db["assistant_proposals"] = []
        self.db["activity_contributions"] = []
        self.db["assistant_conversations"] = []
        self.db["assistant_messages"] = []
        self.db["proactive_scheduler_runs"] = []
        self.db["profiles"] = [
            {"id": "user-1", "email": "owner@example.com", "username": "rajesh", "full_name": "Rajesh Sharma"},
            {"id": "user-2", "email": "member@example.com", "username": "arjun", "full_name": "Arjun Sharma"},
            {"id": "user-3", "email": "outsider@example.com", "username": "outsider", "full_name": "Stranger"},
        ]

    def table(self, name: str) -> FakeQuery:
        return FakeQuery(self.db, name)


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_direct_and_group_messaging_unread_counts_and_authorization() -> None:
    fake = MessagingFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # 1. Owner creates a direct conversation with member
        dm_res = client.post(
            "/api/v1/conversations",
            json={"kind": "direct", "participant_ids": ["user-2"]},
            headers=_auth("token-owner"),
        )
        assert dm_res.status_code == 201
        conv_id = dm_res.json()["id"]

        # 2. Owner sends a message -> unread_count is 0 for owner, 1 for member
        msg_res = client.post(
            f"/api/v1/conversations/{conv_id}/messages",
            json={"content": "Hello Arjun, dinner at 8 PM!"},
            headers=_auth("token-owner"),
        )
        assert msg_res.status_code == 201

        owner_convs = client.get("/api/v1/conversations", headers=_auth("token-owner")).json()
        assert owner_convs[0]["unread_count"] == 0

        member_convs = client.get("/api/v1/conversations", headers=_auth("token-member")).json()
        assert member_convs[0]["unread_count"] == 1

        # 3. Member marks conversation read -> unread_count becomes 0 for member
        read_res = client.post(
            f"/api/v1/conversations/{conv_id}/read",
            json={"last_read_message_id": msg_res.json()["id"]},
            headers=_auth("token-member"),
        )
        assert read_res.status_code == 200
        member_convs_after = client.get("/api/v1/conversations", headers=_auth("token-member")).json()
        assert member_convs_after[0]["unread_count"] == 0

        # 4. Outsider cannot read messages, send messages, or run Catch-Up AI on this conversation
        assert client.get(f"/api/v1/conversations/{conv_id}/messages", headers=_auth("token-outsider")).status_code == 403
        assert (
            client.post(
                f"/api/v1/conversations/{conv_id}/messages",
                json={"content": "Sneaky"},
                headers=_auth("token-outsider"),
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/v1/conversations/{conv_id}/catchup/summary",
                json={"mode": "quick"},
                headers=_auth("token-outsider"),
            ).status_code
            == 403
        )

        # 5. Authorized participant can run Catch-Up AI on their database messages
        sarvam_json = json.dumps(
            {
                "headline": "Dinner Update",
                "summary": "Rajesh reminded Arjun about dinner at 8 PM.",
                "topics": [],
                "decisions": [],
                "upcoming_events": [],
                "announcements": [],
                "tasks_for_user": [],
                "questions_for_user": [],
            }
        )
        with patch(
            "app.services.catchup.call_sarvam_chat",
            new=AsyncMock(return_value=(sarvam_json, "sarvam-105b-conversations")),
        ):
            catchup_res = client.post(
                f"/api/v1/conversations/{conv_id}/catchup/summary",
                json={"mode": "quick"},
                headers=_auth("token-member"),
            )
            assert catchup_res.status_code == 200
            assert catchup_res.json()["headline"] == "Dinner Update"
    finally:
        app.dependency_overrides.clear()


def test_dev_accounts_endpoint_disabled_in_production(monkeypatch: MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    get_settings.cache_clear()
    try:
        res = client.get("/api/dev/accounts")
        assert res.status_code == 404
    finally:
        get_settings.cache_clear()


def test_user_id_lookup_and_direct_chat_reuse_and_self_guard() -> None:
    fake = MessagingFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # Lookup by exact User ID (does not expose email)
        l1 = client.get("/api/profiles/lookup?user_id=user-2", headers=_auth("token-owner"))
        assert l1.status_code == 200
        body = l1.json()
        assert body["id"] == "user-2"
        assert body["is_self"] is False
        assert "email" not in body

        # Lookup self
        l_self = client.get("/api/profiles/lookup?user_id=user-1", headers=_auth("token-owner"))
        assert l_self.status_code == 200
        assert l_self.json()["is_self"] is True

        # Nonexistent user -> 404
        l_missing = client.get("/api/profiles/lookup?user_id=user-999", headers=_auth("token-owner"))
        assert l_missing.status_code == 404

        # Invalid format -> 422
        l_bad = client.get("/api/profiles/lookup?user_id=bad!id", headers=_auth("token-owner"))
        assert l_bad.status_code == 422

        # Self-DM rejected
        dm_self = client.post(
            "/api/v1/conversations",
            json={"kind": "direct", "participant_ids": ["user-1"]},
            headers=_auth("token-owner"),
        )
        assert dm_self.status_code == 422

        # Create DM and reuse existing DM
        dm1 = client.post(
            "/api/v1/conversations",
            json={"kind": "direct", "participant_ids": ["user-2"]},
            headers=_auth("token-owner"),
        )
        assert dm1.status_code == 201
        dm2 = client.post(
            "/api/v1/conversations",
            json={"kind": "direct", "participant_ids": ["user-2"]},
            headers=_auth("token-owner"),
        )
        assert dm2.status_code == 201
        assert dm1.json()["id"] == dm2.json()["id"]
    finally:
        app.dependency_overrides.clear()


def test_demo_access_restricted_to_designated_accounts(monkeypatch: MonkeyPatch) -> None:
    fake = MessagingFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # Unauthenticated rejected
        assert client.get("/api/demo/access").status_code == 401

        # Normal registered user cannot access /api/demo/access and has is_demo_account=False
        me_normal = client.get("/api/profiles/me", headers=_auth("token-member"))
        assert me_normal.status_code == 200
        assert me_normal.json()["is_demo_account"] is False
        assert client.get("/api/demo/access", headers=_auth("token-member")).status_code == 403

        # Designated demo account via DB flag (profiles.is_demo_account = True)
        fake.db["profiles"][0]["is_demo_account"] = True
        me_demo = client.get("/api/profiles/me", headers=_auth("token-owner"))
        assert me_demo.status_code == 200
        assert me_demo.json()["is_demo_account"] is True
        acc_demo = client.get("/api/demo/access", headers=_auth("token-owner"))
        assert acc_demo.status_code == 200
        assert acc_demo.json()["demo_access"] is True

        # Designated demo account via backend allowlist env var
        monkeypatch.setenv("DEMO_ALLOWED_EMAILS", "member@example.com")
        assert client.get("/api/demo/access", headers=_auth("token-member")).status_code == 200
    finally:
        app.dependency_overrides.clear()
