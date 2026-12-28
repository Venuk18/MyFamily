from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.routes.assistant import reset_assistant_rate_limit
from app.supabase_client import get_supabase_admin
from tests.test_activities import ActivitiesFakeSupabase, _auth


def test_draft_is_scoped_and_never_sends():
    reset_assistant_rate_limit()
    fake = ActivitiesFakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        with patch("app.services.assistant.family_message_draft.call_sarvam_json_with_retry",
                   new_callable=AsyncMock) as model:
            model.return_value = ({"recipient_id": "user-2", "content": "See you Sunday"}, "test")
            client = TestClient(app)
            body = {"family_id": "fam-1", "instruction": "Send a message to Rajesh: See you Sunday"}
            assert client.post("/api/v1/assistant/family-message/draft", json=body,
                               headers=_auth("token-outsider")).status_code == 403
            model.assert_not_awaited()
            response = client.post("/api/v1/assistant/family-message/draft", json=body, headers=_auth())
            assert response.status_code == 200
            assert response.json()["recipient_id"] == "user-2"
            assert not fake.db.get("messages")
            model.return_value = ({"recipient_id": "user-3", "content": "Hello"}, "test")
            response = client.post("/api/v1/assistant/family-message/draft", json=body, headers=_auth())
            assert response.json()["recipient_id"] is None
            assert response.json()["clarification"]
    finally:
        app.dependency_overrides.clear()
        reset_assistant_rate_limit()
