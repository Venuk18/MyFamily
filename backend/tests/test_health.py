from pytest import MonkeyPatch
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_reports_api_status(monkeypatch: MonkeyPatch) -> None:
    monkeypatch.delenv("APP_ENV", raising=False)
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "my-family-api",
        "environment": "development",
    }
