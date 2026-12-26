import json
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.routes.assistant import reset_assistant_rate_limit
from app.supabase_client import get_supabase_admin
from tests.test_activities import ActivitiesFakeSupabase, _auth

client = TestClient(app)


def _seed_coorg_messages(fake: ActivitiesFakeSupabase) -> None:
    fake.db["conversations"].append(
        {"id": "conv-coorg", "family_id": "fam-1", "title": "Main Family", "kind": "group"}
    )
    fake.db["conversation_participants"].extend(
        [
            {"conversation_id": "conv-coorg", "user_id": "user-1"},
            {"conversation_id": "conv-coorg", "user_id": "user-2"},
        ]
    )
    fake.db["messages"].extend(
        [
            {
                "id": "msg-coorg-1",
                "conversation_id": "conv-coorg",
                "sender_id": "user-2",
                "content": "Are we still on for the Coorg coffee estate trip next month?",
                "created_at": "2026-12-25T10:00:00Z",
            },
            {
                "id": "msg-coorg-2",
                "conversation_id": "conv-coorg",
                "sender_id": "user-1",
                "content": "Let's book the homestay by Wednesday before prices go up.",
                "created_at": "2026-12-25T10:05:00Z",
            },
            {
                "id": "msg-coorg-3",
                "conversation_id": "conv-coorg",
                "sender_id": "user-2",
                "content": "I'll share the homestay options tonight.",
                "created_at": "2026-12-25T10:10:00Z",
            },
        ]
    )


def test_propose_best_task_from_messages_when_no_tasks_exist_and_sanitize_svg() -> None:
    reset_assistant_rate_limit()
    fake = ActivitiesFakeSupabase()
    _seed_coorg_messages(fake)
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        payload = json.dumps(
            {
                "reply": (
                    "I found something worth following up on. <svg><path d='M0 0'/></svg> "
                    "We should finalize the Coorg homestay booking before Wednesday."
                ),
                "found_in_family_data": True,
                "source_message_ids": ["msg-coorg-2", "msg-coorg-3", "fabricated-id"],
                "findings": [
                    {
                        "kind": "suggestion",
                        "text": "Booking the homestay by Wednesday before prices increase.",
                        "source_message_ids": ["msg-coorg-2"],
                    },
                    {
                        "kind": "commitment",
                        "text": "Arjun volunteered to share homestay options tonight.",
                        "source_message_ids": ["msg-coorg-3"],
                    },
                ],
                "activity_proposal": None,
                "task_proposal": None,
                "recommended_tasks": [
                    {
                        "action": "create",
                        "task_id": None,
                        "title": "Finalize the Coorg homestay booking",
                        "description": "Review options shared tonight and book before Wednesday.",
                        "assigned_to_id": None,
                        "due_date": "not-a-real-date",
                        "priority": "high",
                        "reason": "Prices may go up if not booked before Wednesday.",
                        "workflow_steps": [
                            "Share homestay options tonight",
                            "Family reviews options",
                            "Confirm booking before Wednesday",
                        ],
                        "source_message_ids": ["msg-coorg-2", "msg-coorg-3", "evil-msg"],
                        "missing_fields": [],
                        "ready_to_confirm": True,
                    }
                ],
                "suggested_followups": ["Why this task?", "Who volunteered?"],
                "confidence_note": "No one has accepted the final booking responsibility yet.",
            }
        )
        with patch(
            "app.services.catchup.call_sarvam_chat",
            new=AsyncMock(return_value=(payload, "sarvam-105b-conversations")),
        ) as mock_sarvam:
            res = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={
                    "family_id": "fam-1",
                    "question": "Propose a best task.",
                    "timezone": "Asia/Kolkata",
                },
            )
        assert res.status_code == 200
        body = res.json()
        # Raw <svg> stripped
        assert "<svg" not in body["reply"].lower()
        assert "finalize the Coorg homestay booking" in body["reply"]
        # Only authorized message IDs preserved
        assert body["source_message_ids"] == ["msg-coorg-2", "msg-coorg-3"]
        # Unassigned when nobody accepted booking responsibility
        assert body["task_proposal"]["assigned_to_id"] is None
        # Invalid/invented due_date sanitized to None
        assert body["task_proposal"]["due_date"] is None
        assert body["task_proposal"]["reason"] == "Prices may go up if not booked before Wednesday."
        assert len(body["task_proposal"]["workflow_steps"]) == 3
        assert body["findings"][0]["kind"] == "suggestion"
        assert body["findings"][1]["kind"] == "commitment"
        assert body["suggested_followups"] == ["Why this task?", "Who volunteered?"]
        # No task created before explicit confirmation
        assert len(fake.db["family_tasks"]) == 0

        # Confirming creates exactly one task (even if retried with same idempotency_key)
        confirm_payload = {
            "family_id": "fam-1",
            "title": body["task_proposal"]["title"],
            "description": body["task_proposal"]["description"],
            "priority": body["task_proposal"]["priority"],
            "idempotency_key": "ai-turn-1-0",
        }
        c1 = client.post("/api/v1/tasks", headers=_auth("token-owner"), json=confirm_payload)
        c2 = client.post("/api/v1/tasks", headers=_auth("token-owner"), json=confirm_payload)
        assert c1.status_code == 201
        assert c2.status_code == 201
        assert c1.json()["id"] == c2.json()["id"]
        assert len(fake.db["family_tasks"]) == 1

        # Follow-up question forwards session history to Sarvam
        followup_payload = json.dumps(
            {
                "reply": "It is urgent because prices may increase after Wednesday.",
                "found_in_family_data": True,
                "source_message_ids": ["msg-coorg-2"],
                "findings": [],
                "activity_proposal": None,
                "task_proposal": None,
                "recommended_tasks": [],
                "suggested_followups": [],
            }
        )
        with patch(
            "app.services.catchup.call_sarvam_chat",
            new=AsyncMock(return_value=(followup_payload, "sarvam-105b-conversations")),
        ) as mock_followup:
            res_f = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={
                    "family_id": "fam-1",
                    "question": "Why this task?",
                    "history": [{"question": "Propose a best task.", "reply": body["reply"]}],
                },
            )
        assert res_f.status_code == 200
        sent_messages = mock_followup.call_args.args[0]
        assert "Recent Assistant Session Context:" in sent_messages[1]["content"]
        assert "Propose a best task." in sent_messages[1]["content"]

        # Cross-family isolation remains enforced
        res_other = client.post(
            "/api/v1/assistant/chat",
            headers=_auth("token-owner"),
            json={"family_id": "fam-2", "question": "Propose a best task."},
        )
        assert res_other.status_code == 403
    finally:
        app.dependency_overrides.clear()
