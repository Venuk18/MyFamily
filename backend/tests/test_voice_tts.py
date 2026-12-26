import base64
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app
from app.routes.voice import RATE_LIMIT_MAX_REQUESTS, reset_tts_cache, reset_voice_rate_limit
from app.services.sarvam import (
    SarvamAPIError,
    SarvamConfigError,
    SarvamMalformedResponseError,
    SarvamRateLimitError,
    SarvamTimeoutError,
    call_sarvam_tts,
    detect_tts_language,
)
from app.supabase_client import get_supabase_admin
from tests.test_conversations_and_dev import MessagingFakeSupabase

client = TestClient(app)


@pytest.fixture(autouse=True)
def _reset_state() -> None:
    reset_voice_rate_limit()
    reset_tts_cache()


def _auth(token: str = "token-owner") -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _seed_message(fake: MessagingFakeSupabase, msg_id: str, content: str) -> None:
    fake.db["conversations"].append({"id": "conv-1", "kind": "direct", "title": "DM", "created_by": "user-1"})
    fake.db["conversation_participants"].append({"conversation_id": "conv-1", "user_id": "user-1", "last_read_at": "2026-01-01T00:00:00Z"})
    fake.db["messages"].append({"id": msg_id, "conversation_id": "conv-1", "sender_id": "user-1", "content": content})


def test_detect_tts_language_scripts() -> None:
    assert detect_tts_language("నువ్వు ఎప్పుడు ఇంటికి వస్తావు?") == "te-IN"
    assert detect_tts_language("Dinner is ready at 8 PM") == "en-IN"
    assert detect_tts_language("नमस्ते परिवार") == "hi-IN"
    assert detect_tts_language("வணக்கம்") == "ta-IN"


def test_tts_requires_auth_and_rejects_unauthorized_user() -> None:
    fake = MessagingFakeSupabase()
    _seed_message(fake, "msg-1", "Hello family")
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        assert client.post("/api/voice/synthesize", json={"message_id": "msg-1"}).status_code == 401

        forbidden = client.post(
            "/api/voice/synthesize",
            headers=_auth("token-outsider"),
            json={"message_id": "msg-1"},
        )
        assert forbidden.status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_tts_telugu_english_cache_hit_and_edited_message_invalidation() -> None:
    fake = MessagingFakeSupabase()
    _seed_message(fake, "msg-te", "నువ్వు ఎప్పుడు ఇంటికి వస్తావు?")
    _seed_message(fake, "msg-en", "See you at Sunday lunch!")
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        mock_tts = AsyncMock(return_value=b"RIFFfakewavdata")
        with patch("app.routes.voice.call_sarvam_tts", new=mock_tts):
            # 1. Telugu synthesis -> MISS
            r1 = client.post(
                "/api/voice/synthesize",
                headers=_auth(),
                json={"message_id": "msg-te"},
            )
            assert r1.status_code == 200
            assert r1.headers["content-type"] == "audio/wav"
            assert r1.headers["x-detected-language"] == "te-IN"
            assert r1.headers["x-tts-cache"] == "MISS"
            assert r1.content == b"RIFFfakewavdata"

            # 2. Repeat Telugu request -> HIT (provider not called again)
            r2 = client.post(
                "/api/voice/synthesize",
                headers=_auth(),
                json={"message_id": "msg-te"},
            )
            assert r2.status_code == 200
            assert r2.headers["x-tts-cache"] == "HIT"
            assert mock_tts.await_count == 1

            # 3. Edit message content -> cache invalidated -> MISS
            fake.db["messages"][0]["content"] = "నువ్వు రేపు వస్తావా?"
            r3 = client.post(
                "/api/voice/synthesize",
                headers=_auth(),
                json={"message_id": "msg-te"},
            )
            assert r3.status_code == 200
            assert r3.headers["x-tts-cache"] == "MISS"
            assert mock_tts.await_count == 2

            # 4. English synthesis -> en-IN
            r4 = client.post(
                "/api/voice/synthesize",
                headers=_auth(),
                json={"message_id": "msg-en"},
            )
            assert r4.status_code == 200
            assert r4.headers["x-detected-language"] == "en-IN"
    finally:
        app.dependency_overrides.clear()


def test_tts_validation_and_provider_error_mappings() -> None:
    fake = MessagingFakeSupabase()
    _seed_message(fake, "msg-empty", "   ")
    _seed_message(fake, "msg-long", "a" * 2600)
    _seed_message(fake, "msg-ok", "Hello")
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        assert client.post("/api/voice/synthesize", headers=_auth(), json={"message_id": "msg-empty"}).status_code == 400
        assert client.post("/api/voice/synthesize", headers=_auth(), json={"message_id": "msg-long"}).status_code == 400
        assert (
            client.post(
                "/api/voice/synthesize",
                headers=_auth(),
                json={"message_id": "msg-ok", "language_code": "xx-XX"},
            ).status_code
            == 422
        )

        for exc, code in [
            (SarvamConfigError("no key"), 503),
            (SarvamTimeoutError("timeout"), 504),
            (SarvamRateLimitError("429"), 429),
            (SarvamAPIError("500"), 502),
            (SarvamMalformedResponseError("bad audio"), 502),
        ]:
            with patch("app.routes.voice.call_sarvam_tts", new=AsyncMock(side_effect=exc)):
                res = client.post("/api/voice/synthesize", headers=_auth(), json={"message_id": "msg-ok"})
                assert res.status_code == code
    finally:
        app.dependency_overrides.clear()


def test_tts_rate_limit_enforced() -> None:
    fake = MessagingFakeSupabase()
    _seed_message(fake, "msg-rl", "Hello")
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        with patch("app.routes.voice.call_sarvam_tts", new=AsyncMock(return_value=b"RIFFfakewavdata")):
            for _ in range(RATE_LIMIT_MAX_REQUESTS):
                assert client.post("/api/voice/synthesize", headers=_auth(), json={"message_id": "msg-rl"}).status_code == 200
            assert client.post("/api/voice/synthesize", headers=_auth(), json={"message_id": "msg-rl"}).status_code == 429
    finally:
        app.dependency_overrides.clear()


@pytest.mark.anyio
async def test_call_sarvam_tts_decoding_and_malformed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    get_settings.cache_clear()
    try:
        encoded = base64.b64encode(b"RIFF1234567890").decode("ascii")
        ok_resp = MagicMock(status_code=200)
        ok_resp.json.return_value = {"request_id": "req-1", "audios": [encoded]}
        mock_client = AsyncMock()
        mock_client.__aenter__.return_value.post = AsyncMock(return_value=ok_resp)
        with patch("app.services.sarvam.httpx.AsyncClient", return_value=mock_client):
            audio = await call_sarvam_tts("Hello", "en-IN")
            assert audio == b"RIFF1234567890"

        bad_resp = MagicMock(status_code=200)
        bad_resp.json.return_value = {"audios": ["not-valid-base64!!!"]}
        mock_client.__aenter__.return_value.post = AsyncMock(return_value=bad_resp)
        with patch("app.services.sarvam.httpx.AsyncClient", return_value=mock_client):
            with pytest.raises(SarvamMalformedResponseError):
                await call_sarvam_tts("Hello", "en-IN")

        mock_client.__aenter__.return_value.post = AsyncMock(side_effect=httpx.TimeoutException("t"))
        with patch("app.services.sarvam.httpx.AsyncClient", return_value=mock_client):
            with pytest.raises(SarvamTimeoutError):
                await call_sarvam_tts("Hello", "en-IN")
    finally:
        get_settings.cache_clear()
