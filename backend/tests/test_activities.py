import json
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.services.sarvam import SarvamTimeoutError
from app.supabase_client import get_supabase_admin
from tests.test_conversations_and_dev import MessagingFakeSupabase

client = TestClient(app)


class ActivitiesFakeSupabase(MessagingFakeSupabase):
    def __init__(self) -> None:
        super().__init__()
        self.db["families"] = [
            {"id": "fam-1", "name": "The Sharmas", "description": "Family"},
            {"id": "fam-2", "name": "Other Family", "description": "Other"},
        ]
        self.db["family_members"] = [
            {"id": "fm-1", "family_id": "fam-1", "user_id": "user-1", "role": "owner"},
            {"id": "fm-2", "family_id": "fam-1", "user_id": "user-2", "role": "member"},
            {"id": "fm-3", "family_id": "fam-2", "user_id": "user-3", "role": "owner"},
        ]
        self.db["family_activities"] = []
        self.db["family_activity_participants"] = []


def _auth(token: str = "token-owner") -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_activities_auth_and_family_isolation() -> None:
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        assert client.get("/api/v1/activities?family_id=fam-1").status_code == 401
        assert client.post("/api/v1/activities", json={"family_id": "fam-1", "title": "Dinner", "activity_date": "2027-01-10"}).status_code == 401

        assert client.get("/api/v1/activities?family_id=fam-1", headers=_auth("token-outsider")).status_code == 403
        assert (
            client.post(
                "/api/v1/activities",
                headers=_auth("token-outsider"),
                json={"family_id": "fam-1", "title": "Dinner", "activity_date": "2027-01-10"},
            ).status_code
            == 403
        )
    finally:
        app.dependency_overrides.clear()


def test_create_activity_participants_rsvp_edit_cancel_and_idempotency() -> None:
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # Invalid date rejected
        bad_date = client.post(
            "/api/v1/activities",
            headers=_auth("token-owner"),
            json={"family_id": "fam-1", "title": "Dinner", "activity_date": "not-a-date"},
        )
        assert bad_date.status_code == 422

        # Non-family participant rejected
        bad_part = client.post(
            "/api/v1/activities",
            headers=_auth("token-owner"),
            json={
                "family_id": "fam-1",
                "title": "Dinner",
                "activity_date": "2027-01-10",
                "participant_ids": ["user-3"],
            },
        )
        assert bad_part.status_code == 400

        # Valid creation with duplicate participant_ids deduplicated + idempotency_key
        payload = {
            "family_id": "fam-1",
            "title": "Sunday Family Dinner",
            "category": "dinner",
            "activity_date": "2027-01-10",
            "start_time": "19:30",
            "location": "At home",
            "participant_ids": ["user-2", "user-2"],
            "idempotency_key": "idem-1",
        }
        r1 = client.post("/api/v1/activities", headers=_auth("token-owner"), json=payload)
        assert r1.status_code == 201
        act = r1.json()
        act_id = act["id"]
        assert len(act["participants"]) == 2  # user-1 (creator) + user-2 (deduplicated)

        # Idempotent retry returns the same single activity
        r2 = client.post("/api/v1/activities", headers=_auth("token-owner"), json=payload)
        assert r2.status_code == 201
        assert r2.json()["id"] == act_id
        assert len(fake.db["family_activities"]) == 1

        # Invited member responds to their own invitation
        rsvp = client.patch(
            f"/api/v1/activities/{act_id}/participants/me",
            headers=_auth("token-member"),
            json={"rsvp_status": "accepted"},
        )
        assert rsvp.status_code == 200
        u2_part = next(p for p in rsvp.json()["participants"] if p["user_id"] == "user-2")
        assert u2_part["rsvp_status"] == "accepted"

        # Non-creator member cannot edit or cancel
        assert (
            client.patch(
                f"/api/v1/activities/{act_id}",
                headers=_auth("token-member"),
                json={"title": "Hijacked"},
            ).status_code
            == 403
        )
        assert client.post(f"/api/v1/activities/{act_id}/cancel", headers=_auth("token-member")).status_code == 403

        # Creator can cancel
        cancelled = client.post(f"/api/v1/activities/{act_id}/cancel", headers=_auth("token-owner"))
        assert cancelled.status_code == 200
        assert cancelled.json()["status"] == "cancelled"
    finally:
        app.dependency_overrides.clear()


def test_ai_proposal_does_not_write_before_confirmation_and_handles_failure() -> None:
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        proposal_payload = json.dumps(
            {
                "reply": "Great! I prepared a Family Dinner proposal for 2027-01-10. Please confirm to create it.",
                "found_in_family_data": True,
                "source_message_ids": [],
                "activity_proposal": {
                    "title": "Family Dinner",
                    "description": "Sunday dinner together",
                    "category": "dinner",
                    "activity_date": "2027-01-10",
                    "start_time": "19:00",
                    "location": "At home",
                    "suggested_participant_ids": ["user-2", "outsider-id"],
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
                json={"family_id": "fam-1", "question": "Let's plan a family dinner on 2027-01-10."},
            )
        assert res.status_code == 200
        body = res.json()
        assert body["activity_proposal"]["ready_to_confirm"] is True
        # Outsider ID stripped
        assert body["activity_proposal"]["suggested_participant_ids"] == ["user-2"]
        # CRITICAL: No DB record created before explicit confirmation!
        assert len(fake.db["family_activities"]) == 0

        # Provider failure does not create accidental activities
        with patch(
            "app.services.catchup.call_sarvam_chat",
            new=AsyncMock(side_effect=SarvamTimeoutError("timeout")),
        ):
            err = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "Plan picnic"},
            )
            assert err.status_code == 504
        assert len(fake.db["family_activities"]) == 0

        # Confirmed proposal creates exactly one activity
        prop = body["activity_proposal"]
        create_res = client.post(
            "/api/v1/activities",
            headers=_auth("token-owner"),
            json={
                "family_id": "fam-1",
                "title": prop["title"],
                "description": prop["description"],
                "category": prop["category"],
                "activity_date": prop["activity_date"],
                "start_time": prop["start_time"],
                "location": prop["location"],
                "participant_ids": prop["suggested_participant_ids"],
                "idempotency_key": "ai-turn-1",
            },
        )
        assert create_res.status_code == 201
        assert len(fake.db["family_activities"]) == 1
    finally:
        app.dependency_overrides.clear()


def test_family_member_can_voluntarily_join_open_activity_and_cannot_join_cancelled() -> None:
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # Owner creates an activity without inviting user-2 initially
        res = client.post(
            "/api/v1/activities",
            headers=_auth("token-owner"),
            json={
                "family_id": "fam-1",
                "title": "Family Trivia Night",
                "category": "general",
                "activity_date": "2027-02-10",
                "participant_ids": [],
            },
        )
        assert res.status_code == 201
        act_id = res.json()["id"]

        # Member (user-2) in fam-1 can voluntarily join
        join_res = client.patch(
            f"/api/v1/activities/{act_id}/participants/me",
            headers=_auth("token-member"),
            json={"rsvp_status": "accepted"},
        )
        assert join_res.status_code == 200
        assert any(
            p["user_id"] == "user-2" and p["rsvp_status"] == "accepted"
            for p in join_res.json()["participants"]
        )

        # Outsider (user-3) in fam-2 cannot join
        out_res = client.patch(
            f"/api/v1/activities/{act_id}/participants/me",
            headers=_auth("token-outsider"),
            json={"rsvp_status": "accepted"},
        )
        assert out_res.status_code == 403

        # Cancel activity and verify member cannot join cancelled activity
        assert client.post(f"/api/v1/activities/{act_id}/cancel", headers=_auth("token-owner")).status_code == 200
        cancel_join = client.patch(
            f"/api/v1/activities/{act_id}/participants/me",
            headers=_auth("token-member"),
            json={"rsvp_status": "accepted"},
        )
        assert cancel_join.status_code == 400
    finally:
        app.dependency_overrides.clear()


def test_visibility_invite_only_policy_and_post_creation_invitations() -> None:
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # Owner creates an invite-only activity with no initial invitees
        res = client.post(
            "/api/v1/activities",
            headers=_auth("token-owner"),
            json={
                "family_id": "fam-1",
                "title": "Private Surprise Prep",
                "category": "celebration",
                "activity_date": "2027-03-15",
                "participation_policy": "invite_only",
                "participant_ids": [],
            },
        )
        assert res.status_code == 201
        act_id = res.json()["id"]
        assert res.json()["participation_policy"] == "invite_only"

        # Non-invited family member CAN see it in list and details
        list_res = client.get("/api/v1/activities?family_id=fam-1", headers=_auth("token-member"))
        assert list_res.status_code == 200
        assert any(a["id"] == act_id for a in list_res.json())
        assert client.get(f"/api/v1/activities/{act_id}", headers=_auth("token-member")).status_code == 200

        # Non-invited member CANNOT join an invite-only activity
        denied = client.patch(
            f"/api/v1/activities/{act_id}/participants/me",
            headers=_auth("token-member"),
            json={"rsvp_status": "accepted"},
        )
        assert denied.status_code == 403

        # Non-creator regular member cannot invite others
        assert (
            client.post(
                f"/api/v1/activities/{act_id}/participants",
                headers=_auth("token-member"),
                json={"participant_ids": ["user-2"]},
            ).status_code
            == 403
        )

        # Cross-family invite rejected
        assert (
            client.post(
                f"/api/v1/activities/{act_id}/participants",
                headers=_auth("token-owner"),
                json={"participant_ids": ["user-3"]},
            ).status_code
            == 400
        )

        # Owner invites user-2 post-creation (duplicate IDs deduplicated)
        inv_res = client.post(
            f"/api/v1/activities/{act_id}/participants",
            headers=_auth("token-owner"),
            json={"participant_ids": ["user-2", "user-2"]},
        )
        assert inv_res.status_code == 200
        u2_rows = [p for p in inv_res.json()["participants"] if p["user_id"] == "user-2"]
        assert len(u2_rows) == 1 and u2_rows[0]["rsvp_status"] == "pending"

        # Now invited user-2 can accept
        acc_res = client.patch(
            f"/api/v1/activities/{act_id}/participants/me",
            headers=_auth("token-member"),
            json={"rsvp_status": "accepted"},
        )
        assert acc_res.status_code == 200

        # Authorized members can post interactive ideas/votes, outsiders cannot
        c1 = client.post(
            f"/api/v1/activities/{act_id}/contributions",
            headers=_auth("token-member"),
            json={"contribution_type": "idea", "content": "Let's bring board games!"},
        )
        assert c1.status_code == 201
        assert c1.json()["contribution_type"] == "idea"

        c_out = client.post(
            f"/api/v1/activities/{act_id}/contributions",
            headers=_auth("token-outsider"),
            json={"contribution_type": "idea", "content": "Intruder idea"},
        )
        assert c_out.status_code == 403

        list_c = client.get(f"/api/v1/activities/{act_id}/contributions", headers=_auth("token-owner"))
        assert list_c.status_code == 200
        assert len(list_c.json()) == 1

        # Creator/owner can mark activity completed
        comp_res = client.post(f"/api/v1/activities/{act_id}/complete", headers=_auth("token-owner"))
        assert comp_res.status_code == 200
        assert comp_res.json()["status"] == "completed"
    finally:
        app.dependency_overrides.clear()
