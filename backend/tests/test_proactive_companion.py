import json
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.services.assistant.experience_executor import reset_proposal_store
from app.routes.assistant import reset_assistant_rate_limit
from app.supabase_client import get_supabase_admin
from tests.test_activities import ActivitiesFakeSupabase, _auth

client = TestClient(app)


def test_proactive_opt_in_quiet_hours_limits_and_pause() -> None:
    reset_assistant_rate_limit()
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # 1. Default opt-out: no proactive DM delivered
        d0 = client.post("/api/v1/assistant/proactive/deliver?family_id=fam-1", headers=_auth("token-owner"))
        assert d0.status_code == 200
        assert d0.json()["delivered"] is False
        assert d0.json()["suppressed_reason"] == "proactive_disabled"

        # 2. Opt in with quiet hours covering all day (00:00 - 23:59) -> suppressed
        client.put(
            "/api/v1/assistant/preferences",
            headers=_auth("token-owner"),
            json={
                "family_id": "fam-1",
                "proactive_enabled": True,
                "quiet_hours_start": "00:00",
                "quiet_hours_end": "23:59",
                "timezone": "UTC",
            },
        )
        d1 = client.post("/api/v1/assistant/proactive/deliver?family_id=fam-1", headers=_auth("token-owner"))
        assert d1.json()["delivered"] is False
        assert d1.json()["suppressed_reason"] == "quiet_hours"

        # 3. Clear quiet hours & pause -> suppressed
        client.put(
            "/api/v1/assistant/preferences",
            headers=_auth("token-owner"),
            json={
                "family_id": "fam-1",
                "proactive_enabled": True,
                "quiet_hours_start": "",
                "quiet_hours_end": "",
                "max_daily_proactive": 1,
                "max_weekly_proactive": 3,
            },
        )
        p_res = client.post(
            "/api/v1/assistant/proactive/pause",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "paused": True, "pause_hours": 48},
        )
        assert p_res.status_code == 200
        assert p_res.json()["paused"] is True
        d2 = client.post("/api/v1/assistant/proactive/deliver?family_id=fam-1", headers=_auth("token-owner"))
        assert d2.json()["delivered"] is False
        assert d2.json()["suppressed_reason"] == "paused"

        # 4. Resume & deliver once -> succeeds; second delivery hits daily_limit
        client.post(
            "/api/v1/assistant/proactive/pause",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "paused": False},
        )
        d3 = client.post("/api/v1/assistant/proactive/deliver?family_id=fam-1", headers=_auth("token-owner"))
        assert d3.status_code == 200
        assert d3.json()["delivered"] is True
        assert d3.json()["message"]["sender_name"] == "MyFamily Assistant"

        d4 = client.post("/api/v1/assistant/proactive/deliver?family_id=fam-1", headers=_auth("token-owner"))
        assert d4.json()["delivered"] is False
        assert d4.json()["suppressed_reason"] == "daily_limit"
    finally:
        app.dependency_overrides.clear()


def test_direct_assistant_messaging_reply_read_and_isolation() -> None:
    reset_assistant_rate_limit()
    reset_proposal_store()
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # Opt in user-1
        client.put(
            "/api/v1/assistant/preferences",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "proactive_enabled": True, "interests": ["trivia"]},
        )

        # Deliver proactive DM
        d_res = client.post("/api/v1/assistant/proactive/deliver?family_id=fam-1", headers=_auth("token-owner"))
        assert d_res.status_code == 200
        assert d_res.json()["delivered"] is True

        # Check conversation list shows unread_count == 1
        convs = client.get("/api/v1/assistant/proactive/conversations", headers=_auth("token-owner"))
        assert convs.status_code == 200
        assert len(convs.json()) == 1
        assert convs.json()[0]["unread_count"] == 1

        # Cross-family isolation: outsider cannot read or reply
        assert (
            client.get(
                "/api/v1/assistant/proactive/conversations/fam-1/messages",
                headers=_auth("token-outsider"),
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/api/v1/assistant/proactive/conversations/fam-1/reply",
                headers=_auth("token-outsider"),
                json={"content": "Hello"},
            ).status_code
            == 403
        )

        # Read messages with mark_read=true clears unread
        msgs = client.get(
            "/api/v1/assistant/proactive/conversations/fam-1/messages?mark_read=true",
            headers=_auth("token-owner"),
        )
        assert msgs.status_code == 200
        assert len(msgs.json()) == 1

        convs_after_read = client.get("/api/v1/assistant/proactive/conversations", headers=_auth("token-owner"))
        assert convs_after_read.json()[0]["unread_count"] == 0

        # Multi-turn reply: "Create a quick game" -> generates proposal, then "Yes" -> executes game!
        game_json = json.dumps(
            {
                "title": "Proactive Game Night",
                "description": "Fun quick trivia",
                "game_type": "trivia",
                "instructions": ["Pick best option"],
                "rules": ["Have fun"],
                "questions": [
                    {
                        "round_number": 1,
                        "prompt": "Favorite family snack?",
                        "response_type": "multiple_choice",
                        "options": ["Samosa", "Pakora"],
                        "correct_option_index": 0,
                        "explanation": "Samosa!",
                        "points": 100,
                    }
                ],
            }
        )
        with patch(
            "app.services.games_ai.call_sarvam_chat",
            new=AsyncMock(return_value=(game_json, "sarvam-105b-conversations")),
        ):
            r1 = client.post(
                "/api/v1/assistant/proactive/conversations/fam-1/reply",
                headers=_auth("token-owner"),
                json={"content": "Create a quick game"},
            )
        assert r1.status_code == 200
        assert r1.json()["proposal_id"] is not None

        r2 = client.post(
            "/api/v1/assistant/proactive/conversations/fam-1/reply",
            headers=_auth("token-owner"),
            json={"content": "Yes"},
        )
        assert r2.status_code == 200
        assert r2.json()["execution_status"] == "executed"
        assert r2.json()["navigation_target"].startswith("/games/")

        # Polite decline reply
        r3 = client.post(
            "/api/v1/assistant/proactive/conversations/fam-1/reply",
            headers=_auth("token-owner"),
            json={"content": "Not today"},
        )
        assert r3.status_code == 200
        assert r3.json()["execution_status"] == "snoozed"
    finally:
        app.dependency_overrides.clear()


def test_proactive_scheduler_distributed_lock_and_secret(monkeypatch) -> None:
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    monkeypatch.setenv("PROACTIVE_CRON_SECRET", "top-secret-cron")
    try:
        # Opt in user-1
        client.put(
            "/api/v1/assistant/preferences",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "proactive_enabled": True},
        )

        # Missing/wrong secret -> 403
        bad = client.post("/api/v1/assistant/proactive/run-scheduled?window_key=win-1")
        assert bad.status_code == 403

        # Valid secret -> evaluates & delivers
        ok1 = client.post(
            "/api/v1/assistant/proactive/run-scheduled?window_key=win-1",
            headers={"X-Cron-Secret": "top-secret-cron"},
        )
        assert ok1.status_code == 200
        assert ok1.json()["status"] == "completed"
        assert ok1.json()["evaluated_count"] == 1
        assert ok1.json()["delivered_count"] == 1

        # Second worker with same window_key -> skipped_duplicate
        ok2 = client.post(
            "/api/v1/assistant/proactive/run-scheduled?window_key=win-1",
            headers={"X-Cron-Secret": "top-secret-cron"},
        )
        assert ok2.status_code == 200
        assert ok2.json()["status"] == "skipped_duplicate"

        # Health endpoint
        h = client.get("/api/v1/assistant/proactive/scheduler/health", headers=_auth("token-owner"))
        assert h.status_code == 200
        assert len(h.json()["recent_runs"]) == 1
    finally:
        app.dependency_overrides.clear()


def test_assistant_chat_history_persists_across_sessions_and_isolates_users() -> None:
    reset_assistant_rate_limit()
    reset_proposal_store()
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        ans_json = json.dumps(
            {
                "found_in_family_data": True,
                "reply": "Everyone discussed Sunday lunch.",
                "source_message_ids": [],
                "findings": [],
            }
        )
        with patch(
            "app.services.catchup.call_sarvam_chat",
            new=AsyncMock(return_value=(ans_json, "sarvam-105b-conversations")),
        ):
            r = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "What did we discuss for Sunday?"},
            )
        assert r.status_code == 200

        # Simulate page reload / route return: fetch persisted history from backend
        hist = client.get(
            "/api/v1/assistant/proactive/conversations/fam-1/messages",
            headers=_auth("token-owner"),
        )
        assert hist.status_code == 200
        msgs = hist.json()
        assert len(msgs) == 2
        assert msgs[0]["sender_type"] == "user"
        assert msgs[0]["content"] == "What did we discuss for Sunday?"
        assert msgs[1]["sender_type"] == "assistant"
        assert msgs[1]["content"] == "Everyone discussed Sunday lunch."
        assert msgs[1]["metadata_json"] is not None

        # Another member in same family cannot read user-1's private assistant history
        other_hist = client.get(
            "/api/v1/assistant/proactive/conversations/fam-1/messages",
            headers=_auth("token-member"),
        )
        assert other_hist.status_code == 200
        assert len(other_hist.json()) == 0

        # Start new session preserves previous messages
        ns = client.post(
            "/api/v1/assistant/proactive/conversations/fam-1/new-session",
            headers=_auth("token-owner"),
        )
        assert ns.status_code == 200
        assert len(
            client.get(
                "/api/v1/assistant/proactive/conversations/fam-1/messages",
                headers=_auth("token-owner"),
            ).json()
        ) == 2
    finally:
        app.dependency_overrides.clear()


def test_v2_telugu_game_home_brief_share_to_group_and_bonding_insights() -> None:
    reset_assistant_rate_limit()
    reset_proposal_store()
    fake = ActivitiesFakeSupabase()
    fake.db["conversations"].append(
        {
            "id": "conv-fam-1",
            "family_id": "fam-1",
            "kind": "group",
            "title": "The Sharmas Group",
            "created_by": "user-1",
        }
    )
    fake.db["conversation_participants"].append(
        {"id": "cp-1", "conversation_id": "conv-fam-1", "user_id": "user-1", "last_read_at": "2026-12-27T00:00:00Z"}
    )
    fake.db["messages"].append(
        {
            "id": "msg-unread-1",
            "conversation_id": "conv-fam-1",
            "sender_id": "user-2",
            "content": "Who is joining Sunday dinner?",
            "created_at": "2026-12-28T10:00:00Z",
        }
    )
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # 1. Home brief suppressed before opt-in, active after opt-in with unread count
        b0 = client.get("/api/v1/assistant/proactive/home-brief", headers=_auth("token-owner"))
        assert b0.status_code == 200
        assert b0.json()["suppressed_reason"] == "proactive_disabled"

        client.put(
            "/api/v1/assistant/preferences",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "proactive_enabled": True},
        )
        b1 = client.get("/api/v1/assistant/proactive/home-brief", headers=_auth("token-owner"))
        assert b1.status_code == 200
        assert b1.json()["total_unread_messages"] == 1
        assert "1 unread message" in b1.json()["headline"]

        # 2. Custom Telugu game for 5 people
        telugu_game = json.dumps(
            {
                "title": "తెలుగు కుటుంబ అంచనా ఆట",
                "description": "5 మంది కోసం సరదా తెలుగు ఆట",
                "game_type": "telugu_guessing",
                "max_participants": 5,
                "instructions": ["ప్రశ్న చదివి సమాధానం ఎంచుకోండి."],
                "rules": ["ప్రతి రౌండ్‌కు 100 పాయింట్లు."],
                "questions": [
                    {
                        "round_number": 1,
                        "prompt": "మా ఇంట్లో ఎవరు ప్రతి ఉదయం టీ చేస్తారు?",
                        "response_type": "guessing",
                        "options": ["నాన్న", "అమ్మ", "అర్జున్"],
                        "correct_option_index": 1,
                        "explanation": "అమ్మ!",
                        "points": 100,
                    }
                ],
            }
        )
        with patch(
            "app.services.games_ai.call_sarvam_chat",
            new=AsyncMock(return_value=(telugu_game, "sarvam-105b-conversations")),
        ):
            g_res = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "Create a Telugu family guessing game for five people."},
            )
        assert g_res.status_code == 200
        assert g_res.json()["game_proposal"]["max_participants"] == 5

        # 3. Share experience to family group requires confirmation
        unconfirmed = client.post(
            "/api/v1/assistant/proactive/share-to-group",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "content": "Had a wonderful walk today!", "confirmed": False},
        )
        assert unconfirmed.status_code == 400

        shared = client.post(
            "/api/v1/assistant/proactive/share-to-group",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "content": "Had a wonderful walk today!", "confirmed": True},
        )
        assert shared.status_code == 200
        assert shared.json()["shared"] is True
        assert any(m["content"] == "Had a wonderful walk today!" for m in fake.db["messages"])

        # 4. Consent-aware bonding insights
        ins = client.get("/api/v1/assistant/bonding/insights?family_id=fam-1", headers=_auth("token-owner"))
        assert ins.status_code == 200
        assert ins.json()["consent_enabled"] is True
    finally:
        app.dependency_overrides.clear()
