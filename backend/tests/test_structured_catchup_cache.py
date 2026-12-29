from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.auth import AuthenticatedUser, get_current_user
from app.main import app
from app.routes.conversations import clear_catchup_cache
from app.schemas_catchup import CatchUpMessageInput, CatchUpSummaryRequest
from app.services.catchup import generate_catchup_summary
from app.supabase_client import get_supabase_admin
from tests.test_auth_and_families import FakeSupabase


def test_structured_catchup_parses_sections_and_filters_invalid_ids():
    fake_ai_payload = {
        "headline": "Sunday dinner confirmed & trip planning",
        "summary": "Dinner is confirmed for Sunday at 7 PM and Amit suggested Araku Valley.",
        "key_highlights": [
            {
                "title": "Sunday Dinner",
                "summary": "Confirmed at 7 PM at home.",
                "participants": ["Sunita", "Rajesh"],
                "date_or_time": "Sunday 7 PM",
                "source_message_ids": ["m1", "fake-id"],
            }
        ],
        "structured_decisions": [
            {"text": "Sunday dinner is confirmed at 7 PM.", "status": "confirmed", "source_message_ids": ["m1"]},
            {"text": "Araku Valley road trip proposed.", "status": "suggestion", "source_message_ids": ["m2"]},
        ],
        "action_items": [
            {"task": "Buy jaggery and vegetables", "assigned_to": "Rajesh", "due_date": "Saturday", "source_message_ids": ["m1"]},
        ],
        "upcoming_plans": [
            {"title": "Sunday Dinner", "date_or_time": "Sunday 7 PM", "location": "Home", "source_message_ids": ["m1"]},
        ],
        "family_moments": [
            {"text": "Sunita thanked everyone for planning calmly.", "participants": ["Sunita"], "source_message_ids": ["m1"]},
        ],
        "suggested_followups": ["What did I miss about Sunday dinner?"],
    }

    req = CatchUpSummaryRequest(
        conversation_id="c1",
        conversation_title="Main Family Group",
        mode="quick",
        messages=[
            CatchUpMessageInput(id="m1", sender_id="u1", sender_name="Sunita", timestamp="2026-12-28T10:00:00Z", text="Sunday dinner at 7 PM at home! Rajesh will buy jaggery Saturday."),
            CatchUpMessageInput(id="m2", sender_id="u2", sender_name="Amit", timestamp="2026-12-28T11:00:00Z", text="Maybe Araku Valley next month?"),
        ],
    )

    import asyncio

    with patch(
        "app.services.catchup.call_sarvam_json_with_retry",
        new=AsyncMock(return_value=(fake_ai_payload, "sarvam-test")),
    ):
        res = asyncio.run(generate_catchup_summary(req))

    assert len(res.key_highlights) == 1
    assert res.key_highlights[0].source_message_ids == ["m1"]  # fake-id stripped!
    assert [d.status for d in res.structured_decisions] == ["confirmed", "suggestion"]
    assert res.action_items[0].assigned_to == "Rajesh"
    assert res.action_items[0].due_date == "Saturday"
    assert res.upcoming_plans[0].location == "Home"
    assert len(res.family_moments) == 1


def test_catchup_summary_cache_avoids_redundant_ai_calls_and_isolates_users():
    clear_catchup_cache()
    fake = FakeSupabase()
    now = datetime.now(timezone.utc)
    fake.db["profiles"] = [{"id": "u1", "full_name": "Arjun"}, {"id": "u2", "full_name": "Priya"}]
    fake.db["conversations"] = [{"id": "c1", "title": "Family", "kind": "group", "created_by": "u1"}]
    fake.db["conversation_participants"] = [
        {"conversation_id": "c1", "user_id": "u1", "last_read_at": (now - timedelta(days=1)).isoformat()},
        {"conversation_id": "c1", "user_id": "u2", "last_read_at": (now - timedelta(days=1)).isoformat()},
    ]
    fake.db["messages"] = [
        {"id": "m1", "conversation_id": "c1", "sender_id": "u2", "content": "Dinner at 7 PM!", "created_at": now.isoformat()}
    ]

    ai_mock = AsyncMock(
        return_value=(
            {
                "headline": "Dinner update",
                "summary": "Dinner at 7 PM.",
                "key_highlights": [],
                "structured_decisions": [],
                "action_items": [],
                "upcoming_plans": [],
                "family_moments": [],
            },
            "sarvam-test",
        )
    )

    try:
        app.dependency_overrides[get_supabase_admin] = lambda: fake
        with patch("app.services.catchup.call_sarvam_json_with_retry", new=ai_mock):
            # u1 call 1 -> miss
            app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(id="u1", email="u1@x.com", full_name="Arjun")
            c1 = TestClient(app)
            r1 = c1.post("/api/v1/conversations/c1/catchup/summary", json={"mode": "quick", "period": "last_7_days"})
            assert r1.status_code == 200
            assert r1.json()["cached"] is False
            assert ai_mock.call_count == 1

            # u1 call 2 (identical) -> cache hit!
            r2 = c1.post("/api/v1/conversations/c1/catchup/summary", json={"mode": "quick", "period": "last_7_days"})
            assert r2.status_code == 200
            assert r2.json()["cached"] is True
            assert ai_mock.call_count == 1

            # u2 call 1 -> isolated per user, does NOT reuse u1's cached summary!
            app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(id="u2", email="u2@x.com", full_name="Priya")
            c2 = TestClient(app)
            r3 = c2.post("/api/v1/conversations/c1/catchup/summary", json={"mode": "quick", "period": "last_7_days"})
            assert r3.status_code == 200
            assert r3.json()["cached"] is False
            assert ai_mock.call_count == 2
    finally:
        app.dependency_overrides.clear()
        clear_catchup_cache()
