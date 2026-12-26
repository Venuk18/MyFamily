import json
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.routes.assistant import reset_assistant_rate_limit
from app.supabase_client import get_supabase_admin
from tests.test_activities import ActivitiesFakeSupabase, _auth

client = TestClient(app)


def test_family_and_friends_activity_recommendations_and_isolation() -> None:
    reset_assistant_rate_limit()
    fake = ActivitiesFakeSupabase()
    fake.db["families"][0]["kind"] = "family"
    fake.db["families"].append({"id": "fam-friends", "name": "College Friends", "description": "Friends", "kind": "friends"})
    fake.db["family_members"].append({"id": "fm-friends-1", "family_id": "fam-friends", "user_id": "user-2", "role": "owner"})
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        # 1. Family activity recommendation (short duration, no date yet, no DB write)
        family_payload = json.dumps(
            {
                "reply": "I have an idea for your group! How about a 20-minute Who Knows the Family Best challenge?",
                "found_in_family_data": True,
                "source_message_ids": [],
                "findings": [],
                "activity_proposal": {
                    "title": "Who Knows the Family Best",
                    "description": "Fast-paced trivia about fun family moments.",
                    "category": "general",
                    "activity_type": "quick_game",
                    "target_group_type": "family",
                    "duration_minutes": 20,
                    "materials": ["Paper", "Pens"],
                    "participant_count": 2,
                    "difficulty": "easy",
                    "instructions": ["Write 5 fun questions", "Take turns guessing"],
                    "rules": ["No peeking at old photos", "1 point per correct guess"],
                    "participation_mode": "in_person",
                    "reason": "Fits a quick 20-minute window with zero setup.",
                    "source_message_ids": [],
                    "activity_date": None,
                    "ready_to_confirm": True,
                },
                "task_proposal": None,
                "recommended_tasks": [],
                "suggested_followups": ["Make it remote"],
            }
        )
        with patch(
            "app.services.catchup.call_sarvam_chat",
            new=AsyncMock(return_value=(family_payload, "sarvam-105b-conversations")),
        ) as mock_sarvam:
            res = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "We have 20 minutes. What can we do?"},
            )
        assert res.status_code == 200
        body = res.json()
        assert body["activity_proposal"]["title"] == "Who Knows the Family Best"
        assert body["activity_proposal"]["duration_minutes"] == 20
        assert body["activity_proposal"]["activity_type"] == "quick_game"
        assert body["activity_proposal"]["target_group_type"] == "family"
        assert body["activity_proposal"]["ready_to_confirm"] is True
        assert "type=family" in mock_sarvam.call_args.args[0][1]["content"]
        # No database write before confirmation
        assert len(fake.db["family_activities"]) == 0

        # 2. Friend group remote activity recommendation
        friends_payload = json.dumps(
            {
                "reply": "Here is a remote game for your friend group!",
                "found_in_family_data": True,
                "source_message_ids": [],
                "findings": [],
                "activity_proposal": {
                    "title": "Two Truths and a Travel Lie",
                    "description": "Remote storytelling challenge for six friends.",
                    "category": "general",
                    "activity_type": "bonding_game",
                    "target_group_type": "friends",
                    "duration_minutes": 30,
                    "materials": [],
                    "participant_count": 6,
                    "difficulty": "easy",
                    "instructions": ["Each friend shares 3 travel stories"],
                    "rules": ["Everyone votes before the reveal"],
                    "participation_mode": "remote",
                    "reason": "Works great over video call for friends.",
                    "source_message_ids": [],
                    "ready_to_confirm": True,
                },
                "task_proposal": None,
                "recommended_tasks": [],
                "suggested_followups": [],
            }
        )
        with patch(
            "app.services.catchup.call_sarvam_chat",
            new=AsyncMock(return_value=(friends_payload, "sarvam-105b-conversations")),
        ) as mock_friends:
            res_f = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-member"),
                json={"family_id": "fam-friends", "question": "Suggest an activity everyone can participate in remotely."},
            )
        assert res_f.status_code == 200
        prop_f = res_f.json()["activity_proposal"]
        assert prop_f["participation_mode"] == "remote"
        assert prop_f["target_group_type"] == "friends"
        assert prop_f["participant_count"] == 6
        assert "type=friends" in mock_friends.call_args.args[0][1]["content"]

        # 3. Family isolation: token-owner is NOT a member of fam-friends
        res_iso = client.post(
            "/api/v1/assistant/chat",
            headers=_auth("token-owner"),
            json={"family_id": "fam-friends", "question": "Suggest a game."},
        )
        assert res_iso.status_code == 403

        # 4. Confirming creates the activity in DB
        c_res = client.post(
            "/api/v1/activities",
            headers=_auth("token-owner"),
            json={
                "family_id": "fam-1",
                "title": body["activity_proposal"]["title"],
                "description": body["activity_proposal"]["description"],
                "category": body["activity_proposal"]["category"],
                "activity_date": "2027-02-01",
                "idempotency_key": "stage1-act-1",
            },
        )
        assert c_res.status_code == 201
        assert len(fake.db["family_activities"]) == 1
    finally:
        app.dependency_overrides.clear()


def test_invalid_ai_activity_output_is_normalized_safely() -> None:
    reset_assistant_rate_limit()
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        bad_payload = json.dumps(
            {
                "reply": "Try this <svg><path d='M0 0'/></svg> creative challenge!",
                "found_in_family_data": True,
                "source_message_ids": ["nonexistent-msg"],
                "findings": [],
                "activity_proposal": {
                    "title": "Family Sketch Relay",
                    "description": "Draw and guess.",
                    "category": "not_a_real_category",
                    "activity_type": "invalid_type",
                    "target_group_type": "aliens",
                    "duration_minutes": -5,
                    "participant_count": "many",
                    "difficulty": "impossible",
                    "participation_mode": "telepathy",
                    "source_message_ids": ["fabricated-id"],
                    "activity_date": "bad-date",
                    "ready_to_confirm": True,
                },
                "task_proposal": None,
                "recommended_tasks": [],
                "suggested_followups": [],
            }
        )
        with patch(
            "app.services.catchup.call_sarvam_chat",
            new=AsyncMock(return_value=(bad_payload, "sarvam-105b-conversations")),
        ):
            res = client.post(
                "/api/v1/assistant/chat",
                headers=_auth("token-owner"),
                json={"family_id": "fam-1", "question": "Surprise our group with something fun."},
            )
        assert res.status_code == 200
        body = res.json()
        assert "<svg" not in body["reply"].lower()
        prop = body["activity_proposal"]
        assert prop["category"] == "general"
        assert prop["activity_type"] == "general"
        assert prop["duration_minutes"] is None
        assert prop["participant_count"] is None
        assert prop["difficulty"] == "easy"
        assert prop["participation_mode"] == "in_person"
        assert prop["activity_date"] is None
        assert prop["source_message_ids"] == []
        assert len(fake.db["family_activities"]) == 0
    finally:
        app.dependency_overrides.clear()
