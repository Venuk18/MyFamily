from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from app.main import app
from app.routes.username_auth import _signup_attempts
from app.supabase_client import get_supabase_admin
from tests.test_activities import ActivitiesFakeSupabase


def test_username_registration_creates_confirmed_account_without_email():
    fake = ActivitiesFakeSupabase()
    fake.auth.admin = MagicMock()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    _signup_attempts.clear()
    try:
        client = TestClient(app)
        body = {"username": "rajesh_new", "full_name": "Rajesh", "password": "test-password-123"}
        response = client.post("/api/auth/register-username", json=body)
        assert response.status_code == 201
        attributes = fake.auth.admin.create_user.call_args.args[0]
        assert attributes["email"] == "rajesh_new@myfamily.invalid"
        assert attributes["email_confirm"] is True
        assert attributes["user_metadata"]["username"] == "rajesh_new"
        assert client.post("/api/auth/register-username", json={**body, "password": "short"}).status_code == 422
    finally:
        app.dependency_overrides.clear()
        _signup_attempts.clear()
