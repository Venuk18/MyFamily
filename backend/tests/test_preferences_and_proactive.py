import json
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.routes.assistant import reset_assistant_rate_limit
from app.supabase_client import get_supabase_admin
from tests.test_activities import ActivitiesFakeSupabase, _auth

client = TestClient(app)


def test_preferences_crud_validation_isolation_and_prompt_personalization() -> None:
    reset_assistant_rate_limit()
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # Outsider rejected
        assert client.get("/api/v1/assistant/preferences?family_id=fam-1", headers=_auth("token-outsider")).status_code == 403

        # Defaults returned for member
        get_def = client.get("/api/v1/assistant/preferences?family_id=fam-1", headers=_auth("token-owner"))
        assert get_def.status_code == 200
        assert get_def.json()["proactive_enabled"] is False
        assert get_def.json()["preferred_duration_minutes"] == 20

        # Invalid quiet hours rejected
        bad_qh = client.put(
            "/api/v1/assistant/preferences",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "quiet_hours_start": "25:99"},
        )
        assert bad_qh.status_code == 422

        # Save preferences
        upd = client.put(
            "/api/v1/assistant/preferences",
            headers=_auth("token-owner"),
            json={
                "family_id": "fam-1",
                "interests": ["cooking", "trivia"],
                "favorite_games": ["Who Knows the Group Best?"],
                "preferred_categories": ["bonding"],
                "communication_style": "playful",
                "preferred_duration_minutes": 15,
                "participation_mode": "remote",
                "proactive_enabled": True,
                "suggestion_frequency": "balanced",
                "cooldown_hours": 12,
            },
        )
        assert upd.status_code == 200
        assert upd.json()["interests"] == ["cooking", "trivia"]
        assert upd.json()["communication_style"] == "playful"
        assert upd.json()["proactive_enabled"] is True

        # Verify preferences enter assistant prompt
        ai_payload = json.dumps(
            {
                "reply": "Here is a 15-minute remote cooking trivia idea!",
                "found_in_family_data": True,
                "source_message_ids": [],
                "findings": [],
                "activity_proposal": None,
                "task_proposal": None,
                "recommended_tasks": [],
                "suggested_followups": [],
            }
        )
        with patch(
            "app.services.catchup.call_sarvam_chat",
            new=AsyncMock(return_value=(ai_payload, "sarvam-105b-conversations")),
        ) as mock_sarvam:
            chat_res = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "Any updates on dinner?"},
            )
        assert chat_res.status_code == 200
        sent_prompt = mock_sarvam.call_args.args[0][1]["content"]
        assert "Explicit User Preferences:" in sent_prompt
        assert "interests=cooking, trivia" in sent_prompt
        assert "style=playful" in sent_prompt
    finally:
        app.dependency_overrides.clear()


def test_proactive_suggestions_priority_quiet_hours_cooldown_and_dismissal() -> None:
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # 1. Opt-out / disabled by default
        dis = client.get("/api/v1/assistant/proactive?family_id=fam-1", headers=_auth("token-owner"))
        assert dis.status_code == 200
        assert dis.json()["suggestion"] is None
        assert dis.json()["suppressed_reason"] == "proactive_disabled"

        # 2. Enable proactive suggestions -> Activity prioritized first with explainable rationale
        client.put(
            "/api/v1/assistant/preferences",
            headers=_auth("token-owner"),
            json={
                "family_id": "fam-1",
                "proactive_enabled": True,
                "interests": ["photography"],
                "preferred_duration_minutes": 25,
                "cooldown_hours": 24,
            },
        )
        ok_res = client.get(
            "/api/v1/assistant/proactive?family_id=fam-1&timezone=Asia/Kolkata",
            headers=_auth("token-owner"),
        )
        assert ok_res.status_code == 200
        sug = ok_res.json()["suggestion"]
        assert sug is not None
        assert sug["experience_type"] == "activity"
        assert "photography" in sug["title"]
        assert "2 members" in sug["rationale"]

        # 3. Dismissing records feedback and enforces cooldown
        fb = client.post(
            "/api/v1/assistant/proactive/feedback",
            headers=_auth("token-owner"),
            json={
                "family_id": "fam-1",
                "suggestion_key": sug["suggestion_key"],
                "experience_type": sug["experience_type"],
                "title": sug["title"],
                "rationale": sug["rationale"],
                "action": "dismissed",
            },
        )
        assert fb.status_code == 200
        cool_res = client.get("/api/v1/assistant/proactive?family_id=fam-1", headers=_auth("token-owner"))
        assert cool_res.json()["suggestion"] is None
        assert cool_res.json()["suppressed_reason"] == "cooldown"

        # 4. Quiet hours suppress suggestions
        client.put(
            "/api/v1/assistant/preferences",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "quiet_hours_start": "00:00", "quiet_hours_end": "23:59"},
        )
        qh_res = client.get("/api/v1/assistant/proactive?family_id=fam-1", headers=_auth("token-owner"))
        assert qh_res.json()["suggestion"] is None
        assert qh_res.json()["suppressed_reason"] == "quiet_hours"

        # 5. Cross-family isolation
        assert client.get("/api/v1/assistant/proactive?family_id=fam-2", headers=_auth("token-owner")).status_code == 403
    finally:
        app.dependency_overrides.clear()
