from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app
from app.routes.voice import RATE_LIMIT_MAX_REQUESTS, reset_translation_cache, reset_voice_rate_limit
from app.services.sarvam import (
    SarvamAPIError,
    SarvamConfigError,
    SarvamMalformedResponseError,
    SarvamRateLimitError,
    SarvamTimeoutError,
    call_sarvam_translate,
)
from app.supabase_client import get_supabase_admin
from tests.test_conversations_and_dev import MessagingFakeSupabase

client = TestClient(app)


@pytest.fixture(autouse=True)
def _reset_state() -> None:
    reset_voice_rate_limit()
    reset_translation_cache()


def _auth(token: str = "token-owner") -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _seed_message(fake: MessagingFakeSupabase, msg_id: str, content: str) -> None:
    if not fake.db["conversations"]:
        fake.db["conversations"].append({"id": "conv-1", "kind": "direct", "title": "DM", "created_by": "user-1"})
        fake.db["conversation_participants"].append(
            {"conversation_id": "conv-1", "user_id": "user-1", "last_read_at": "2026-01-01T00:00:00Z"}
        )
    fake.db["messages"].append({"id": msg_id, "conversation_id": "conv-1", "sender_id": "user-1", "content": content})


def test_translate_requires_auth_and_rejects_unauthorized_user() -> None:
    fake = MessagingFakeSupabase()
    _seed_message(fake, "msg-1", "నువ్వు ఎప్పుడు ఇంటికి వస్తావు?")
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        assert (
            client.post("/api/voice/translate", json={"message_id": "msg-1", "target_language": "en-IN"}).status_code
            == 401
        )
        assert (
            client.post(
                "/api/voice/translate",
                headers=_auth("token-outsider"),
                json={"message_id": "msg-1", "target_language": "en-IN"},
            ).status_code
            == 403
        )
    finally:
        app.dependency_overrides.clear()


def test_translate_telugu_english_cache_hit_and_edit_invalidation() -> None:
    fake = MessagingFakeSupabase()
    _seed_message(fake, "msg-te", "నువ్వు ఎప్పుడు ఇంటికి వస్తావు?")
    _seed_message(fake, "msg-en", "When are you coming home?")
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        mock_translate = AsyncMock(
            side_effect=[
                ("When are you coming home?", "te-IN"),
                ("When will you come tomorrow?", "te-IN"),
                ("మీరు ఎప్పుడు ఇంటికి వస్తున్నారు?", "en-IN"),
            ]
        )
        with patch("app.routes.voice.call_sarvam_translate", new=mock_translate):
            # 1. Telugu -> English (cache miss)
            r1 = client.post(
                "/api/voice/translate",
                headers=_auth(),
                json={"message_id": "msg-te", "target_language": "en-IN"},
            )
            assert r1.status_code == 200
            body1 = r1.json()
            assert body1["translated_text"] == "When are you coming home?"
            assert body1["original_text"] == "నువ్వు ఎప్పుడు ఇంటికి వస్తావు?"
            assert body1["original_language"] == "te-IN"
            assert body1["target_language"] == "en-IN"

            # 2. Repeat -> cache hit (mock not called again)
            r2 = client.post(
                "/api/voice/translate",
                headers=_auth(),
                json={"message_id": "msg-te", "target_language": "en-IN"},
            )
            assert r2.status_code == 200
            assert mock_translate.await_count == 1

            # 3. Edit message -> cache invalidated
            fake.db["messages"][0]["content"] = "నువ్వు రేపు వస్తావా?"
            r3 = client.post(
                "/api/voice/translate",
                headers=_auth(),
                json={"message_id": "msg-te", "target_language": "en-IN"},
            )
            assert r3.status_code == 200
            assert r3.json()["translated_text"] == "When will you come tomorrow?"
            assert mock_translate.await_count == 2

            # 4. English -> Telugu
            r4 = client.post(
                "/api/voice/translate",
                headers=_auth(),
                json={"message_id": "msg-en", "target_language": "te-IN"},
            )
            assert r4.status_code == 200
            assert r4.json()["target_language"] == "te-IN"
            assert mock_translate.await_count == 3
    finally:
        app.dependency_overrides.clear()


def test_translate_validation_and_provider_errors() -> None:
    fake = MessagingFakeSupabase()
    _seed_message(fake, "msg-empty", "   ")
    _seed_message(fake, "msg-long", "a" * 1200)
    _seed_message(fake, "msg-ok", "Hello family")
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        assert (
            client.post("/api/voice/translate", headers=_auth(), json={"message_id": "msg-empty", "target_language": "en-IN"}).status_code
            == 400
        )
        assert (
            client.post("/api/voice/translate", headers=_auth(), json={"message_id": "msg-long", "target_language": "te-IN"}).status_code
            == 400
        )
        assert (
            client.post("/api/voice/translate", headers=_auth(), json={"message_id": "msg-ok", "target_language": "xx-XX"}).status_code
            == 422
        )

        for exc, code in [
            (SarvamConfigError("missing key"), 503),
            (SarvamTimeoutError("timeout"), 504),
            (SarvamRateLimitError("429"), 429),
            (SarvamAPIError("500"), 502),
            (SarvamMalformedResponseError("bad"), 502),
        ]:
            with patch("app.routes.voice.call_sarvam_translate", new=AsyncMock(side_effect=exc)):
                res = client.post(
                    "/api/voice/translate",
                    headers=_auth(),
                    json={"message_id": "msg-ok", "target_language": "te-IN"},
                )
                assert res.status_code == code
    finally:
        app.dependency_overrides.clear()


def test_translate_rate_limit_and_profile_preferred_language() -> None:
    fake = MessagingFakeSupabase()
    _seed_message(fake, "msg-rl", "Hello")
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        upd = client.patch(
            "/api/profiles/me",
            headers=_auth(),
            json={"full_name": "Rajesh Sharma", "preferred_language": "te-IN"},
        )
        assert upd.status_code == 200
        assert upd.json()["preferred_language"] == "te-IN"

        with patch("app.routes.voice.call_sarvam_translate", new=AsyncMock(return_value=("హలో", "en-IN"))):
            for _ in range(RATE_LIMIT_MAX_REQUESTS):
                assert (
                    client.post(
                        "/api/voice/translate",
                        headers=_auth(),
                        json={"message_id": "msg-rl", "target_language": "te-IN"},
                    ).status_code
                    == 200
                )
            assert (
                client.post(
                    "/api/voice/translate",
                    headers=_auth(),
                    json={"message_id": "msg-rl", "target_language": "te-IN"},
                ).status_code
                == 429
            )
    finally:
        app.dependency_overrides.clear()


@pytest.mark.anyio
async def test_call_sarvam_translate_provider_parsing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    get_settings.cache_clear()
    try:
        ok_resp = MagicMock(status_code=200)
        ok_resp.json.return_value = {"translated_text": "When will you come?", "source_language_code": "te-IN"}
        mock_client = AsyncMock()
        mock_client.__aenter__.return_value.post = AsyncMock(return_value=ok_resp)
        with patch("app.services.sarvam.httpx.AsyncClient", return_value=mock_client):
            translated, src = await call_sarvam_translate("నువ్వు ఎప్పుడు వస్తావు?", "en-IN")
            assert translated == "When will you come?"
            assert src == "te-IN"

        mock_client.__aenter__.return_value.post = AsyncMock(side_effect=httpx.TimeoutException("t"))
        with patch("app.services.sarvam.httpx.AsyncClient", return_value=mock_client):
            with pytest.raises(SarvamTimeoutError):
                await call_sarvam_translate("Hello", "te-IN")
    finally:
        get_settings.cache_clear()
