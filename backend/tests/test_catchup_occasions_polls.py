from datetime import date, datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.auth import AuthenticatedUser, get_current_user
from app.main import app
from app.schemas_catchup import CatchUpSummaryResponse
from app.services.festival_calendar import (
    FESTIVAL_CALENDAR,
    get_upcoming_festivals,
    resolve_festival_date,
)
from app.supabase_client import get_supabase_admin
from tests.test_auth_and_families import FakeSupabase


def _client(fake: FakeSupabase, user: AuthenticatedUser) -> TestClient:
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    return TestClient(app)


def test_festival_calendar_size_moving_dates_and_localization():
    assert 20 <= len(FESTIVAL_CALENDAR) <= 30

    diwali = next(f for f in FESTIVAL_CALENDAR if f.slug == "diwali")
    assert resolve_festival_date(diwali, 2025) == date(2025, 10, 20)
    assert resolve_festival_date(diwali, 2026) == date(2026, 11, 8)
    assert resolve_festival_date(diwali, 2027) == date(2027, 10, 29)

    sankranti = next(f for f in FESTIVAL_CALENDAR if f.slug == "sankranti")
    assert resolve_festival_date(sankranti, 2026) == date(2026, 1, 14)
    assert resolve_festival_date(sankranti, 2027) == date(2027, 1, 15)

    # Late December should surface New Year & Sankranti in Telugu
    upcoming_te = get_upcoming_festivals(
        reference_date=date(2026, 12, 29),
        days_ahead=20,
        language="te-IN",
    )
    slugs = [u["slug"] for u in upcoming_te]
    assert "new_year" in slugs
    assert "sankranti" in slugs
    ny = next(u for u in upcoming_te if u["slug"] == "new_year")
    assert ny["days_until"] == 3
    assert "కొత్త సంవత్సరం" in ny["greeting"]


def test_catchup_zero_unread_and_empty_history():
    fake = FakeSupabase()
    fake.db["profiles"] = [{"id": "u1", "full_name": "Arjun"}, {"id": "u2", "full_name": "Priya"}]
    fake.db["conversations"] = [
        {"id": "c_empty", "title": "Quiet Group", "kind": "group", "created_by": "u1"},
        {"id": "c_read", "title": "Family Group", "kind": "group", "created_by": "u1"},
    ]
    now = datetime.now(timezone.utc)
    future_read = (now + timedelta(minutes=5)).isoformat()
    fake.db["conversation_participants"] = [
        {"conversation_id": "c_empty", "user_id": "u1", "last_read_at": now.isoformat()},
        {"conversation_id": "c_read", "user_id": "u1", "last_read_at": future_read},
    ]
    fake.db["messages"] = [
        {
            "id": "m1",
            "conversation_id": "c_read",
            "sender_id": "u2",
            "content": "Let's meet for lunch Sunday at 1 PM.",
            "created_at": (now - timedelta(hours=2)).isoformat(),
        },
        {
            "id": "m2",
            "conversation_id": "c_read",
            "sender_id": "u1",
            "content": "Sounds great, I'll bring dessert!",
            "created_at": (now - timedelta(hours=1)).isoformat(),
        },
    ]

    client = _client(fake, AuthenticatedUser(id="u1", email="u1@x.com", full_name="Arjun"))
    try:
        # 1. Empty history returns friendly empty state (never 400 or fabricated summary)
        r_empty = client.post(
            "/api/v1/conversations/c_empty/catchup/summary",
            json={"mode": "quick", "period": "today", "timezone": "Asia/Kolkata"},
        )
        assert r_empty.status_code == 200
        assert r_empty.json()["empty_history"] is True
        assert r_empty.json()["analyzed_message_count"] == 0

        # 2. Zero unread WITH existing history generates real summary & labels unread vs read
        mock_summary = CatchUpSummaryResponse(
            mode="quick",
            conversation_id="c_read",
            conversation_title="Family Group",
            analyzed_message_count=2,
            headline="Sunday lunch plans",
            summary="Priya proposed lunch Sunday at 1 PM and Arjun volunteered dessert.",
            model_used="sarvam-test",
        )
        with patch(
            "app.routes.conversations.generate_catchup_summary",
            new=AsyncMock(return_value=mock_summary),
        ):
            r_zero = client.post(
                "/api/v1/conversations/c_read/catchup/summary",
                json={"mode": "quick", "period": "since_last_visit", "timezone": "Asia/Kolkata"},
            )
            assert r_zero.status_code == 200
            body = r_zero.json()
            assert body["is_all_caught_up"] is True
            assert body["unread_message_count"] == 0
            assert body["read_message_count"] == 2
            assert body["empty_history"] is False
    finally:
        app.dependency_overrides.clear()


def test_occasions_reminders_dedup_and_polls_multi_account_security():
    fake = FakeSupabase()
    fake.db["profiles"] = [
        {"id": "u1", "full_name": "Arjun"},
        {"id": "u2", "full_name": "Priya"},
        {"id": "u3", "full_name": "Outsider"},
    ]
    fake.db["families"] = [{"id": "fam1", "name": "Sharmas", "kind": "family"}]
    fake.db["family_members"] = [
        {"family_id": "fam1", "user_id": "u1", "role": "owner"},
        {"family_id": "fam1", "user_id": "u2", "role": "member"},
    ]
    fake.db["member_experience_preferences"] = []
    fake.db["family_occasions"] = []
    fake.db["occasion_reminder_events"] = []
    fake.db["family_polls"] = []
    fake.db["family_poll_options"] = []
    fake.db["family_poll_votes"] = []

    u1 = AuthenticatedUser(id="u1", email="u1@x.com", full_name="Arjun")
    u2 = AuthenticatedUser(id="u2", email="u2@x.com", full_name="Priya")
    u3 = AuthenticatedUser(id="u3", email="u3@x.com", full_name="Outsider")

    try:
        c1 = _client(fake, u1)
        # Add family birthday
        add_occ = c1.post(
            "/api/v1/occasions",
            json={"family_id": "fam1", "title": "Mom's Birthday", "occasion_type": "birthday", "month": 1, "day": 2},
        )
        assert add_occ.status_code == 201

        # Upcoming returns both New Year & Mom's Birthday
        up = c1.get("/api/v1/occasions/upcoming?family_id=fam1&days_ahead=15&reference_date=2026-12-29")
        assert up.status_code == 200
        occs = up.json()["occasions"]
        ny = next(o for o in occs if o["slug"] == "new_year")
        assert ny["should_remind"] is True
        assert any(o["title"] == "Mom's Birthday" for o in occs)

        # Dismiss reminder -> deduplicated on refetch
        act = c1.post(
            "/api/v1/occasions/reminders/action",
            json={
                "family_id": "fam1",
                "occasion_key": ny["occasion_key"],
                "reminder_offset_days": ny["reminder_offset_days"],
                "action": "dismissed",
            },
        )
        assert act.status_code == 200
        up_after = c1.get("/api/v1/occasions/upcoming?family_id=fam1&days_ahead=15&reference_date=2026-12-29")
        ny_after = next(o for o in up_after.json()["occasions"] if o["slug"] == "new_year")
        assert ny_after["reminder_status"] == "dismissed"
        assert ny_after["should_remind"] is False

        # Poll creation requires explicit confirmation
        unconfirmed = c1.post(
            "/api/v1/polls",
            json={"family_id": "fam1", "question": "Where for New Year?", "options": ["Home", "Cafe"], "confirmed": False},
        )
        assert unconfirmed.status_code == 400

        # Confirm and publish poll
        poll_res = c1.post(
            "/api/v1/polls",
            json={
                "family_id": "fam1",
                "question": "Where should we celebrate New Year?",
                "options": ["At home", "Restaurant", "Family outing", "Online gathering"],
                "occasion_key": ny["occasion_key"],
                "confirmed": True,
            },
        )
        assert poll_res.status_code == 201
        poll = poll_res.json()
        pid = poll["id"]
        opt_home, opt_rest = poll["options"][0]["id"], poll["options"][1]["id"]

        # Account 1 votes twice -> changes vote, no duplicate!
        v1 = c1.post(f"/api/v1/polls/{pid}/vote", json={"option_id": opt_home})
        assert v1.status_code == 200
        assert v1.json()["total_participants"] == 1
        v1b = c1.post(f"/api/v1/polls/{pid}/vote", json={"option_id": opt_rest})
        assert v1b.status_code == 200
        assert v1b.json()["total_participants"] == 1
        assert v1b.json()["my_option_id"] == opt_rest

        # Account 2 votes -> total participants is 2 with 50%/50%
        c2 = _client(fake, u2)
        v2 = c2.post(f"/api/v1/polls/{pid}/vote", json={"option_id": opt_home})
        assert v2.status_code == 200
        body2 = v2.json()
        assert body2["total_participants"] == 2
        assert body2["options"][0]["percentage"] == 50
        assert body2["options"][1]["percentage"] == 50

        # Account 3 (outsider) blocked from viewing or voting on family poll!
        c3 = _client(fake, u3)
        assert c3.get("/api/v1/polls?family_id=fam1").status_code == 403
        assert c3.post(f"/api/v1/polls/{pid}/vote", json={"option_id": opt_home}).status_code == 403
        assert c3.get("/api/v1/occasions/upcoming?family_id=fam1").status_code == 403
    finally:
        app.dependency_overrides.clear()
