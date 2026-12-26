import json
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.sarvam import (
    SarvamAPIError,
    SarvamMalformedResponseError,
    SarvamRateLimitError,
    SarvamTimeoutError,
    call_sarvam_chat,
    parse_sarvam_json,
)

client = TestClient(app)


# --- 1-7: Sarvam Response Parsing ---


def test_parse_valid_json() -> None:
    parsed = parse_sarvam_json('{"headline": "Ok", "summary": "All good"}')
    assert parsed["headline"] == "Ok"


def test_parse_markdown_fenced_json() -> None:
    raw = 'Here is the summary:\n```json\n{"headline": "Fenced", "summary": "Works"}\n```'
    parsed = parse_sarvam_json(raw)
    assert parsed["headline"] == "Fenced"


def test_parse_json_surrounded_by_harmless_text() -> None:
    raw = 'Sure! Here is your catch-up: {"headline": "Surrounded", "summary": "Clean"} Let me know if needed.'
    parsed = parse_sarvam_json(raw)
    assert parsed["headline"] == "Surrounded"


def test_parse_empty_invalid_and_truncated_json() -> None:
    with pytest.raises(SarvamMalformedResponseError, match="empty"):
        parse_sarvam_json("   ")

    with pytest.raises(SarvamMalformedResponseError, match="not valid JSON"):
        parse_sarvam_json("This is just plain text with no JSON at all.")

    with pytest.raises(SarvamMalformedResponseError, match="truncated"):
        parse_sarvam_json('{"headline": "Cut off", "summary": "Incomp')


# --- 10-12: Sarvam HTTP errors, 429 rate limit, timeout, unexpected structure ---


@pytest.mark.anyio
async def test_call_sarvam_chat_handles_rate_limit_http_error_timeout_and_bad_structure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    from app.config import get_settings

    get_settings.cache_clear()

    try:
        # 429 Rate Limit
        resp_429 = MagicMock(status_code=429, text="Rate limited")
        mock_client = AsyncMock()
        mock_client.__aenter__.return_value.post = AsyncMock(return_value=resp_429)
        with patch("app.services.sarvam.httpx.AsyncClient", return_value=mock_client):
            with pytest.raises(SarvamRateLimitError):
                await call_sarvam_chat([{"role": "user", "content": "hi"}])

        # 500 Upstream Error
        resp_500 = MagicMock(status_code=500, text="Server error")
        resp_500.json.return_value = {"message": "Upstream failure"}
        mock_client.__aenter__.return_value.post = AsyncMock(return_value=resp_500)
        with patch("app.services.sarvam.httpx.AsyncClient", return_value=mock_client):
            with pytest.raises(SarvamAPIError, match="500"):
                await call_sarvam_chat([{"role": "user", "content": "hi"}])

        # Unexpected structure
        resp_bad = MagicMock(status_code=200)
        resp_bad.json.return_value = {"unexpected": True}
        mock_client.__aenter__.return_value.post = AsyncMock(return_value=resp_bad)
        with patch("app.services.sarvam.httpx.AsyncClient", return_value=mock_client):
            with pytest.raises(SarvamMalformedResponseError, match="unexpected response format"):
                await call_sarvam_chat([{"role": "user", "content": "hi"}])

        # Timeout
        mock_client.__aenter__.return_value.post = AsyncMock(side_effect=httpx.TimeoutException("timeout"))
        with patch("app.services.sarvam.httpx.AsyncClient", return_value=mock_client):
            with pytest.raises(SarvamTimeoutError):
                await call_sarvam_chat([{"role": "user", "content": "hi"}])
    finally:
        get_settings.cache_clear()


# --- 13-14: Bounded Retry Success & Controlled Fallback ---


def test_retry_success_after_first_malformed_response() -> None:
    valid_json = json.dumps(
        {
            "headline": "Recovered on Retry",
            "summary": "Rajesh confirmed Sunday lunch.",
            "decisions": [{"text": "Sunday lunch at 1 PM", "source_message_ids": ["m1"]}],
        }
    )
    mock_chat = AsyncMock(
        side_effect=[
            ("Not valid JSON at all!", "sarvam-105b-conversations"),
            (valid_json, "sarvam-105b-conversations"),
        ]
    )

    with patch("app.services.catchup.call_sarvam_chat", new=mock_chat):
        res = client.post(
            "/api/v1/catchup/summary",
            json={
                "conversation_id": "c1",
                "conversation_title": "Family",
                "messages": [
                    {
                        "id": "m1",
                        "sender_id": "u1",
                        "sender_name": "Rajesh",
                        "timestamp": "Today",
                        "text": "Sunday lunch at 1 PM.",
                    }
                ],
            },
        )

    assert res.status_code == 200
    assert res.json()["is_fallback"] is False
    assert res.json()["headline"] == "Recovered on Retry"
    assert mock_chat.await_count == 2


def test_retry_failure_returns_controlled_fallback() -> None:
    mock_chat = AsyncMock(
        side_effect=[
            ("Broken output 1", "sarvam-105b-conversations"),
            ("Broken output 2", "sarvam-105b-conversations"),
        ]
    )

    with patch("app.services.catchup.call_sarvam_chat", new=mock_chat):
        res = client.post(
            "/api/v1/catchup/summary",
            json={
                "conversation_id": "c1",
                "conversation_title": "Family",
                "messages": [
                    {
                        "id": "m1",
                        "sender_id": "u1",
                        "sender_name": "Rajesh",
                        "timestamp": "Today",
                        "text": "Sunday lunch at 1 PM.",
                    }
                ],
            },
        )

    assert res.status_code == 200
    body = res.json()
    assert body["is_fallback"] is True
    assert "unexpected format" in body["summary"].lower()
    assert mock_chat.await_count == 2


# --- Large conversation batching & deduplication ---


def test_large_conversation_batching_and_deduplication() -> None:
    large_messages = [
        {
            "id": f"m-{i}",
            "sender_id": f"u-{i % 3}",
            "sender_name": ["Rajesh", "Sunita", "Priya"][i % 3],
            "timestamp": f"Day {i // 10 + 1}",
            "text": f"Message {i}: discussing Sunday Jan 4 lunch.",
        }
        for i in range(42)
    ]

    batch1 = json.dumps(
        {
            "headline": "Sunday Jan 4 Lunch",
            "summary": "Family planned Sunday Jan 4 lunch.",
            "decisions": [{"text": "Meet Sunday Jan 4", "source_message_ids": ["m-1"]}],
        }
    )
    batch2 = json.dumps(
        {
            "headline": "Sunday Jan 4 Lunch",
            "summary": "Confirmed catering and dessert.",
            "decisions": [{"text": "Meet Sunday Jan 4", "source_message_ids": ["m-40", "fake-id"]}],
        }
    )

    mock_chat = AsyncMock(
        side_effect=[
            (batch1, "sarvam-105b-conversations"),
            (batch2, "sarvam-105b-conversations"),
        ]
    )

    with patch("app.services.catchup.call_sarvam_chat", new=mock_chat):
        res = client.post(
            "/api/v1/catchup/summary",
            json={
                "conversation_id": "c-large",
                "conversation_title": "Main Family Group",
                "messages": large_messages,
            },
        )

    assert res.status_code == 200
    body = res.json()
    assert body["batches_processed"] == 2
    assert body["analyzed_message_count"] == 42
    # Deduplicated decision merges valid source IDs and strips fake-id
    assert len(body["decisions"]) == 1
    assert body["decisions"][0]["source_message_ids"] == ["m-1", "m-40"]
