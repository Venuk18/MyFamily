import json
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.routes.assistant import reset_assistant_rate_limit
from app.services.sarvam import SarvamTimeoutError
from app.supabase_client import get_supabase_admin
from tests.test_activities import ActivitiesFakeSupabase

client = TestClient(app)


def _auth(token: str = "token-owner") -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_tasks_auth_family_isolation_and_assignee_validation() -> None:
    fake = ActivitiesFakeSupabase()
    fake.db["family_activities"].append(
        {
            "id": "act-fam2",
            "family_id": "fam-2",
            "title": "Other trip",
            "activity_date": "2028-01-10",
            "status": "proposed",
            "created_by": "user-3",
        }
    )
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        assert client.get("/api/v1/tasks?family_id=fam-1").status_code == 401
        assert client.post("/api/v1/tasks", json={"family_id": "fam-1", "title": "Buy milk"}).status_code == 401

        assert client.get("/api/v1/tasks?family_id=fam-1", headers=_auth("token-outsider")).status_code == 403
        assert (
            client.post(
                "/api/v1/tasks",
                headers=_auth("token-outsider"),
                json={"family_id": "fam-1", "title": "Buy milk"},
            ).status_code
            == 403
        )

        # Assignee outside family rejected
        bad_assignee = client.post(
            "/api/v1/tasks",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "title": "Buy milk", "assigned_to": "user-3"},
        )
        assert bad_assignee.status_code == 400

        # Linked activity from another family rejected
        bad_act = client.post(
            "/api/v1/tasks",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "title": "Buy milk", "activity_id": "act-fam2"},
        )
        assert bad_act.status_code == 400
    finally:
        app.dependency_overrides.clear()


def test_task_lifecycle_overdue_counts_notifications_and_idempotency() -> None:
    fake = ActivitiesFakeSupabase()
    fake.db["family_activities"].append(
        {
            "id": "act-fam1",
            "family_id": "fam-1",
            "title": "Family Trip",
            "activity_date": "2028-01-15",
            "status": "confirmed",
            "created_by": "user-1",
        }
    )
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # 1. Create overdue task assigned to user-2, linked to act-fam1
        payload = {
            "family_id": "fam-1",
            "title": "Buy groceries",
            "description": "Vegetables and milk",
            "assigned_to": "user-2",
            "activity_id": "act-fam1",
            "due_date": "2020-01-01",
            "priority": "high",
            "idempotency_key": "task-idem-1",
        }
        r1 = client.post("/api/v1/tasks", headers=_auth("token-owner"), json=payload)
        assert r1.status_code == 201
        task = r1.json()
        task_id = task["id"]
        assert task["assigned_to_name"] == "Arjun Sharma"
        assert task["linked_activity"]["title"] == "Family Trip"
        assert task["is_overdue"] is True

        # Idempotent duplicate returns same task
        r2 = client.post("/api/v1/tasks", headers=_auth("token-owner"), json=payload)
        assert r2.status_code == 201
        assert r2.json()["id"] == task_id
        assert len(fake.db["family_tasks"]) == 1

        # Notification created for user-2
        notifs = client.get("/api/v1/tasks/notifications/me", headers=_auth("token-member")).json()
        assert len(notifs) == 1
        assert notifs[0]["kind"] == "task_assigned"

        # Dashboard counts & overdue filter
        listed = client.get("/api/v1/tasks?family_id=fam-1&view=overdue", headers=_auth("token-member")).json()
        assert listed["counts"]["total"] == 1
        assert listed["counts"]["overdue"] == 1
        assert len(listed["items"]) == 1

        # Assignee cannot cancel task (only creator/admin can)
        assert client.post(f"/api/v1/tasks/{task_id}/cancel", headers=_auth("token-member")).status_code == 403

        # Assignee marks task completed -> completed_at set, overdue becomes False
        done = client.post(f"/api/v1/tasks/{task_id}/complete", headers=_auth("token-member"))
        assert done.status_code == 200
        assert done.json()["status"] == "completed"
        assert done.json()["completed_at"] is not None
        assert done.json()["is_overdue"] is False

        # Creator cancels a second task; cancelled -> completed transition rejected
        t2 = client.post(
            "/api/v1/tasks",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "title": "Pay bill"},
        ).json()
        assert client.post(f"/api/v1/tasks/{t2['id']}/cancel", headers=_auth("token-owner")).status_code == 200
        assert client.post(f"/api/v1/tasks/{t2['id']}/complete", headers=_auth("token-owner")).status_code == 400
    finally:
        app.dependency_overrides.clear()


def test_ai_task_proposal_requires_confirmation_and_handles_failure() -> None:
    reset_assistant_rate_limit()
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        proposal_payload = json.dumps(
            {
                "reply": "I can create this task for Arjun: Buy groceries tomorrow.",
                "found_in_family_data": True,
                "source_message_ids": [],
                "activity_proposal": None,
                "task_proposal": {
                    "action": "create",
                    "title": "Buy groceries",
                    "description": "Get fresh vegetables",
                    "assigned_to_id": "user-2",
                    "due_date": "2028-01-12",
                    "priority": "medium",
                    "missing_fields": [],
                    "ready_to_confirm": True,
                },
            }
        )
        with patch(
            "app.services.catchup.call_sarvam_chat",
            new=AsyncMock(return_value=(proposal_payload, "sarvam-105b-conversations")),
        ):
            res = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "Assign Arjun to buy groceries on 2028-01-12."},
            )
        assert res.status_code == 200
        prop = res.json()["task_proposal"]
        assert prop["ready_to_confirm"] is True
        assert prop["assigned_to_id"] == "user-2"
        # CRITICAL: No task created before explicit confirmation
        assert len(fake.db["family_tasks"]) == 0

        # Provider failure creates zero tasks
        with patch(
            "app.services.catchup.call_sarvam_chat",
            new=AsyncMock(side_effect=SarvamTimeoutError("timeout")),
        ):
            assert (
                client.post(
                    "/api/v1/assistant/chat",
                    headers=_auth("token-owner"),
                    json={"family_id": "fam-1", "question": "Remind Dad to pay bill"},
                ).status_code
                == 504
            )
        assert len(fake.db["family_tasks"]) == 0

        # Explicit confirmation creates exactly one task
        created = client.post(
            "/api/v1/tasks",
            headers=_auth("token-owner"),
            json={
                "family_id": "fam-1",
                "title": prop["title"],
                "description": prop["description"],
                "assigned_to": prop["assigned_to_id"],
                "due_date": prop["due_date"],
                "priority": prop["priority"],
                "idempotency_key": "ai-task-1",
            },
        )
        assert created.status_code == 201
        assert len(fake.db["family_tasks"]) == 1
    finally:
        app.dependency_overrides.clear()
