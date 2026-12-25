import json
import re
from typing import Any

import httpx

from app.config import get_settings


class SarvamError(Exception):
    """Base exception for Sarvam AI integration failures."""


class SarvamConfigError(SarvamError):
    """Raised when SARVAM_API_KEY is missing."""


class SarvamTimeoutError(SarvamError):
    """Raised when Sarvam AI times out."""


class SarvamAPIError(SarvamError):
    """Raised when Sarvam AI returns a non-2xx response or invalid payload."""


def _strip_code_fences(raw: str) -> str:
    cleaned = raw.strip()
    match = re.match(r"^```(?:json)?\s*\n?(.*?)\n?```$", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if match:
        return match.group(1).strip()
    return cleaned


async def call_sarvam_chat(
    messages: list[dict[str, str]],
    *,
    temperature: float = 0.2,
    max_tokens: int = 1200,
) -> tuple[str, str]:
    """Send a chat completion request to Sarvam AI and return (content, model)."""
    settings = get_settings()
    if not settings.sarvam_api_key:
        raise SarvamConfigError("SARVAM_API_KEY is not configured on the backend.")

    headers = {
        "api-subscription-key": settings.sarvam_api_key,
        "Content-Type": "application/json",
    }
    payload: dict[str, Any] = {
        "model": settings.sarvam_chat_model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }

    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            response = await client.post(settings.sarvam_api_url, headers=headers, json=payload)
    except httpx.TimeoutException as exc:
        raise SarvamTimeoutError("Sarvam AI timed out while generating a response. Please try again.") from exc
    except httpx.RequestError as exc:
        raise SarvamAPIError(f"Could not reach Sarvam AI: {exc}") from exc

    if response.status_code >= 400:
        detail = response.text[:300]
        try:
            err_json = response.json()
            if isinstance(err_json, dict):
                detail = str(err_json.get("message") or err_json.get("detail") or err_json.get("error") or detail)
        except Exception:
            pass
        raise SarvamAPIError(f"Sarvam AI returned {response.status_code}: {detail}")

    try:
        data = response.json()
        content = data["choices"][0]["message"]["content"]
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise SarvamAPIError("Sarvam AI returned an unexpected response format.") from exc

    if not isinstance(content, str) or not content.strip():
        raise SarvamAPIError("Sarvam AI returned an empty response.")

    return content.strip(), settings.sarvam_chat_model


def parse_sarvam_json(raw_content: str) -> dict[str, Any]:
    """Parse JSON returned by Sarvam, stripping optional markdown fences."""
    cleaned = _strip_code_fences(raw_content)
    try:
        parsed = json.loads(cleaned)
    except ValueError as exc:
        # Attempt to locate the first JSON object in the text
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end != -1 and end > start:
            try:
                parsed = json.loads(cleaned[start : end + 1])
            except ValueError as inner_exc:
                raise SarvamAPIError("Sarvam AI response was not valid JSON.") from inner_exc
        else:
            raise SarvamAPIError("Sarvam AI response was not valid JSON.") from exc

    if not isinstance(parsed, dict):
        raise SarvamAPIError("Sarvam AI JSON response must be an object.")
    return parsed
