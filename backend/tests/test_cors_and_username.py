from types import SimpleNamespace

from fastapi.testclient import TestClient
from postgrest.exceptions import APIError
from pytest import MonkeyPatch

from app.config import get_settings
from app.main import app
from app.supabase_client import get_supabase_admin
from tests.test_auth_and_families import FakeSupabase

client = TestClient(app, raise_server_exceptions=False)


def test_cors_preflight_allows_localhost_and_127_origins() -> None:
    for origin in ("http://localhost:5173", "http://127.0.0.1:5173"):
        res = client.options(
            "/api/profiles/check-username",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "PATCH",
                "Access-Control-Request-Headers": "Authorization,Content-Type",
            },
        )
        assert res.status_code == 200
        assert res.headers.get("access-control-allow-origin") == origin
        methods = res.headers.get("access-control-allow-methods", "")
        for expected in ("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"):
            assert expected in methods


def test_missing_supabase_credentials_returns_503_with_cors(monkeypatch: MonkeyPatch) -> None:
    monkeypatch.setenv("SUPABASE_URL", "")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "")
    get_settings.cache_clear()
    app.dependency_overrides.clear()

    try:
        res = client.get(
            "/api/profiles/check-username?username=venuk18",
            headers={"Origin": "http://127.0.0.1:5173"},
        )
        assert res.status_code == 503
        assert res.headers.get("access-control-allow-origin") == "http://127.0.0.1:5173"
        assert "not configured" in res.json()["detail"].lower()
    finally:
        get_settings.cache_clear()


def test_username_available_taken_and_invalid() -> None:
    fake = FakeSupabase()
    fake.db["profiles"].append(
        {
            "id": "u1",
            "email": "taken@example.com",
            "username": "venuk18",
            "full_name": "Venu",
        }
    )
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        taken = client.get(
            "/api/profiles/check-username?username=venuk18",
            headers={"Origin": "http://localhost:5173"},
        )
        assert taken.status_code == 200
        assert taken.json() == {"username": "venuk18", "available": False}
        assert taken.headers.get("access-control-allow-origin") == "http://localhost:5173"

        avail = client.get(
            "/api/profiles/check-username?username=new_user_1",
            headers={"Origin": "http://127.0.0.1:5173"},
        )
        assert avail.status_code == 200
        assert avail.json() == {"username": "new_user_1", "available": True}
        assert avail.headers.get("access-control-allow-origin") == "http://127.0.0.1:5173"

        invalid = client.get(
            "/api/profiles/check-username?username=bad-name!",
            headers={"Origin": "http://localhost:5173"},
        )
        assert invalid.status_code == 422
        assert invalid.headers.get("access-control-allow-origin") == "http://localhost:5173"
    finally:
        app.dependency_overrides.clear()


def test_missing_profiles_table_returns_503_with_cors() -> None:
    class MissingTableQuery:
        def select(self, _cols: str) -> "MissingTableQuery":
            return self

        def eq(self, _col: str, _val: object) -> "MissingTableQuery":
            return self

        def limit(self, _n: int) -> "MissingTableQuery":
            return self

        def execute(self) -> SimpleNamespace:
            raise APIError(
                {
                    "message": "Could not find the table 'public.profiles' in the schema cache",
                    "code": "PGRST205",
                }
            )

    class MissingTableSupabase:
        def table(self, _name: str) -> MissingTableQuery:
            return MissingTableQuery()

    app.dependency_overrides[get_supabase_admin] = lambda: MissingTableSupabase()
    try:
        res = client.get(
            "/api/profiles/check-username?username=venuk18",
            headers={"Origin": "http://127.0.0.1:5173"},
        )
        assert res.status_code == 503
        assert res.headers.get("access-control-allow-origin") == "http://127.0.0.1:5173"
        assert "migrations" in res.json()["detail"].lower()
    finally:
        app.dependency_overrides.clear()


def test_unhandled_500_still_includes_cors_header() -> None:
    class ExplodingSupabase:
        def table(self, _name: str) -> object:
            raise RuntimeError("Unexpected boom")

    app.dependency_overrides[get_supabase_admin] = lambda: ExplodingSupabase()
    try:
        res = client.get(
            "/api/profiles/check-username?username=venuk18",
            headers={"Origin": "http://localhost:5173"},
        )
        assert res.status_code == 500
        assert res.headers.get("access-control-allow-origin") == "http://localhost:5173"
        assert res.json() == {"detail": "Internal server error."}
    finally:
        app.dependency_overrides.clear()
