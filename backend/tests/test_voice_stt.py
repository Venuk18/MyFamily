import glob
import os
import tempfile
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app
from app.routes.voice import reset_voice_rate_limit
from app.services.sarvam import (
    SarvamAPIError,
    SarvamConfigError,
    SarvamMalformedResponseError,
    SarvamRateLimitError,
    SarvamTimeoutError,
    call_sarvam_stt,
)
from app.supabase_client import get_supabase_admin
from tests.test_auth_and_families import FakeSupabase

client = TestClient(app)


@pytest.fixture(autouse=True)
def _reset_limits() -> None:
    reset_voice_rate_limit()


def _auth_header() -> dict[str, str]:
    return {"Authorization": "Bearer token-owner"}


def test_voice_transcribe_requires_authentication() -> None:
    fake = FakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        res = client.post(
            "/api/voice/transcribe",
            files={"file": ("voice.webm", b"RIFFfake", "audio/webm")},
        )
        assert res.status_code == 401
    finally:
        app.dependency_overrides.clear()


def test_voice_transcribe_valid_audio_and_temp_cleanup() -> None:
    fake = FakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    before_tmp = set(glob.glob(os.path.join(tempfile.gettempdir(), "*.webm")))
    try:
        with patch(
            "app.routes.voice.call_sarvam_stt",
            new=AsyncMock(return_value=("Hello family, dinner at 8 PM!", "en-IN")),
        ):
            res = client.post(
                "/api/voice/transcribe",
                headers=_auth_header(),
                data={"duration_sec": "4"},
                files={"file": ("recording.webm", b"\x1a\x45\xdf\xa3fake-webm-bytes", "audio/webm;codecs=opus")},
            )

        assert res.status_code == 200
        assert res.json() == {
            "transcribed_text": "Hello family, dinner at 8 PM!",
            "detected_language": "en-IN",
            "status": "ok",
        }
        after_tmp = set(glob.glob(os.path.join(tempfile.gettempdir(), "*.webm")))
        assert after_tmp == before_tmp
    finally:
        app.dependency_overrides.clear()


def test_voice_transcribe_empty_unsupported_and_invalid_duration() -> None:
    fake = FakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        empty = client.post(
            "/api/voice/transcribe",
            headers=_auth_header(),
            files={"file": ("empty.webm", b"", "audio/webm")},
        )
        assert empty.status_code == 400

        unsupported = client.post(
            "/api/voice/transcribe",
            headers=_auth_header(),
            files={"file": ("notes.txt", b"hello", "text/plain")},
        )
        assert unsupported.status_code == 415

        bad_duration = client.post(
            "/api/voice/transcribe",
            headers=_auth_header(),
            data={"duration_sec": "90"},
            files={"file": ("voice.webm", b"bytes", "audio/webm")},
        )
        assert bad_duration.status_code == 400
    finally:
        app.dependency_overrides.clear()


def test_voice_transcribe_error_mappings() -> None:
    fake = FakeSupabase()
    app.dependency_overrides[get_supabase_admin] = lambda: fake
    try:
        cases = [
            (SarvamConfigError("Missing key"), 503),
            (SarvamRateLimitError("Rate limit"), 429),
            (SarvamTimeoutError("Timeout"), 504),
            (SarvamMalformedResponseError("Bad JSON"), 502),
            (SarvamAPIError("Upstream 500"), 502),
        ]
        for exc, expected_code in cases:
            with patch("app.routes.voice.call_sarvam_stt", new=AsyncMock(side_effect=exc)):
                res = client.post(
                    "/api/voice/transcribe",
                    headers=_auth_header(),
                    files={"file": ("voice.webm", b"audio-bytes", "audio/webm")},
                )
                assert res.status_code == expected_code
    finally:
        app.dependency_overrides.clear()


@pytest.mark.anyio
async def test_call_sarvam_stt_provider_responses(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    get_settings.cache_clear()
    try:
        # Success with unknown language -> returns None (never fabricates language)
        ok_resp = MagicMock(status_code=200)
        ok_resp.json.return_value = {"transcript": "Namaste everyone", "language_code": "unknown"}
        mock_client = AsyncMock()
        mock_client.__aenter__.return_value.post = AsyncMock(return_value=ok_resp)
        with patch("app.services.sarvam.httpx.AsyncClient", return_value=mock_client):
            text, lang = await call_sarvam_stt(b"wav-bytes", "voice.wav", "audio/wav")
            assert text == "Namaste everyone"
            assert lang is None

        # Timeout
        mock_client.__aenter__.return_value.post = AsyncMock(side_effect=httpx.TimeoutException("t"))
        with patch("app.services.sarvam.httpx.AsyncClient", return_value=mock_client):
            with pytest.raises(SarvamTimeoutError):
                await call_sarvam_stt(b"wav-bytes", "voice.wav", "audio/wav")
    finally:
        get_settings.cache_clear()
