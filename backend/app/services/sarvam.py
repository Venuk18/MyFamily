import json
import logging
import re
from typing import Any

import httpx

from app.config import get_settings

logger = logging.getLogger(__name__)


class SarvamError(Exception):
    """Base exception for Sarvam AI integration failures."""


class SarvamConfigError(SarvamError):
    """Raised when SARVAM_API_KEY is missing."""


class SarvamTimeoutError(SarvamError):
    """Raised when Sarvam AI times out."""


class SarvamRateLimitError(SarvamError):
    """Raised when Sarvam AI returns HTTP 429 rate limit."""


class SarvamAPIError(SarvamError):
    """Raised when Sarvam AI returns a non-2xx response or unexpected transport error."""


class SarvamMalformedResponseError(SarvamAPIError):
    """Raised when Sarvam AI returns empty, truncated, or unparseable JSON content."""


def _strip_code_fences(raw: str) -> str:
    cleaned = raw.strip()
    match = re.match(r"^```(?:json)?\s*\n?(.*?)\n?```$", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if match:
        return match.group(1).strip()
    # Also handle a fenced JSON block embedded inside surrounding prose
    embedded = re.search(r"```(?:json)?\s*\n(.*?)\n```", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if embedded:
        return embedded.group(1).strip()
    return cleaned


def _extract_content_text(message_obj: dict[str, Any]) -> str:
    content = message_obj.get("content")
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, dict) and isinstance(item.get("text"), str):
                parts.append(item["text"])
            elif isinstance(item, str):
                parts.append(item)
        return "\n".join(parts).strip()
    return ""


def parse_sarvam_json(raw_content: str) -> dict[str, Any]:
    """
    Parse a JSON object returned by Sarvam AI.
    Supports raw JSON, Markdown-fenced JSON, and JSON with harmless surrounding text
    via JSONDecoder.raw_decode (never uses eval or blind first/last brace slicing).
    """
    if not isinstance(raw_content, str) or not raw_content.strip():
        logger.warning("Sarvam parse failure: category=empty_content")
        raise SarvamMalformedResponseError("Sarvam AI returned an empty response.")

    cleaned = _strip_code_fences(raw_content)

    # 1. Direct parse
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
        logger.warning("Sarvam parse failure: category=non_object_json type=%s", type(parsed).__name__)
        raise SarvamMalformedResponseError("Sarvam AI JSON response must be an object.")
    except json.JSONDecodeError:
        pass

    # 2. Unambiguous single JSON object extraction using JSONDecoder.raw_decode
    decoder = json.JSONDecoder()
    candidates: list[dict[str, Any]] = []
    idx = 0
    while idx < len(cleaned):
        brace_pos = cleaned.find("{", idx)
        if brace_pos == -1:
            break
        try:
            obj, end_idx = decoder.raw_decode(cleaned, brace_pos)
            if isinstance(obj, dict):
                candidates.append(obj)
                idx = end_idx
                continue
        except json.JSONDecodeError:
            pass
        idx = brace_pos + 1

    if len(candidates) == 1:
        return candidates[0]
    if len(candidates) > 1:
        # Prefer the largest valid top-level JSON object if one clearly holds the structured payload
        best = max(candidates, key=lambda d: len(d))
        if len(best) >= 2:
            return best

    # Detect likely truncation (unclosed opening brace)
    if "{" in cleaned and cleaned.count("{") > cleaned.count("}"):
        logger.warning("Sarvam parse failure: category=truncated_json len=%d", len(cleaned))
        raise SarvamMalformedResponseError("Sarvam AI response was truncated before completing JSON.")

    logger.warning("Sarvam parse failure: category=invalid_json len=%d", len(cleaned))
    raise SarvamMalformedResponseError("Sarvam AI response was not valid JSON.")


async def call_sarvam_chat(
    messages: list[dict[str, str]],
    *,
    temperature: float = 0.15,
    max_tokens: int = 2200,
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
        logger.warning("Sarvam API timeout: model=%s", settings.sarvam_chat_model)
        raise SarvamTimeoutError("Sarvam AI timed out while generating a response. Please try again.") from exc
    except httpx.RequestError as exc:
        logger.error("Sarvam transport error: model=%s err=%s", settings.sarvam_chat_model, type(exc).__name__)
        raise SarvamAPIError(f"Could not reach Sarvam AI: {exc}") from exc

    logger.info("Sarvam HTTP response: status=%d model=%s", response.status_code, settings.sarvam_chat_model)

    if response.status_code == 429:
        raise SarvamRateLimitError("Sarvam AI rate limit reached. Please wait a moment and retry.")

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
        choice = data["choices"][0]
        finish_reason = choice.get("finish_reason")
        content = _extract_content_text(choice["message"])
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        logger.warning("Sarvam parse failure: category=unexpected_response_structure")
        raise SarvamMalformedResponseError("Sarvam AI returned an unexpected response format.") from exc

    logger.info(
        "Sarvam completion metadata: model=%s finish_reason=%s content_len=%d",
        settings.sarvam_chat_model,
        finish_reason,
        len(content),
    )

    if not content:
        logger.warning("Sarvam parse failure: category=empty_content")
        raise SarvamMalformedResponseError("Sarvam AI returned an empty response.")

    if finish_reason == "length":
        logger.warning("Sarvam parse failure: category=truncated_length content_len=%d", len(content))
        # Still allow parse_sarvam_json to run if it happened to close cleanly, otherwise it raises truncated error
    return content, settings.sarvam_chat_model


async def call_sarvam_json_with_retry(
    messages: list[dict[str, str]],
    *,
    temperature: float = 0.15,
    max_tokens: int = 2200,
    chat_fn: Any = None,
) -> tuple[dict[str, Any], str]:
    """
    Call Sarvam AI and parse JSON, performing at most ONE bounded retry
    if the first response is malformed/truncated.
    """
    invoke = chat_fn or call_sarvam_chat
    try:
        raw_content, model_used = await invoke(
            messages,
            temperature=temperature,
            max_tokens=max_tokens,
        )
        return parse_sarvam_json(raw_content), model_used
    except SarvamMalformedResponseError as first_err:
        logger.warning("Retrying Sarvam once after malformed response: %s", first_err)
        retry_messages = [
            *messages,
            {
                "role": "user",
                "content": (
                    "Your previous response could not be parsed as valid JSON. "
                    "Respond ONLY with a single valid, complete JSON object matching the exact schema. "
                    "Do not include markdown code fences or extra text."
                ),
            },
        ]
        raw_retry, model_used = await invoke(
            retry_messages,
            temperature=0.05,
            max_tokens=max_tokens,
        )
        return parse_sarvam_json(raw_retry), model_used


async def call_sarvam_stt(
    audio_bytes: bytes,
    filename: str,
    content_type: str,
    *,
    language_code: str = "unknown",
) -> tuple[str, str | None]:
    """
    Send an audio file to Sarvam Speech-to-Text API and return (transcript, detected_language).
    Never logs audio contents or API keys.
    """
    settings = get_settings()
    if not settings.sarvam_api_key:
        raise SarvamConfigError("SARVAM_API_KEY is not configured on the backend.")

    clean_mime = content_type.split(";", 1)[0].strip().lower() or "audio/webm"
    headers = {"api-subscription-key": settings.sarvam_api_key}
    files = {"file": (filename, audio_bytes, clean_mime)}
    data = {
        "model": settings.sarvam_stt_model,
        "mode": "transcribe",
        "language_code": language_code,
    }

    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            response = await client.post(settings.sarvam_stt_url, headers=headers, files=files, data=data)
    except httpx.TimeoutException as exc:
        logger.warning("Sarvam STT timeout: model=%s", settings.sarvam_stt_model)
        raise SarvamTimeoutError("Sarvam STT timed out while transcribing audio. Please try again.") from exc
    except httpx.RequestError as exc:
        logger.error("Sarvam STT transport error: model=%s err=%s", settings.sarvam_stt_model, type(exc).__name__)
        raise SarvamAPIError(f"Could not reach Sarvam STT: {exc}") from exc

    logger.info("Sarvam STT HTTP response: status=%d model=%s", response.status_code, settings.sarvam_stt_model)

    if response.status_code == 429:
        raise SarvamRateLimitError("Sarvam STT rate limit reached. Please wait a moment and retry.")

    if response.status_code >= 400:
        detail = response.text[:300]
        try:
            err_json = response.json()
            if isinstance(err_json, dict):
                detail = str(err_json.get("message") or err_json.get("detail") or err_json.get("error") or detail)
        except Exception:
            pass
        raise SarvamAPIError(f"Sarvam STT returned {response.status_code}: {detail}")

    try:
        payload = response.json()
        transcript = payload.get("transcript")
    except (ValueError, AttributeError) as exc:
        logger.warning("Sarvam STT parse failure: category=invalid_json")
        raise SarvamMalformedResponseError("Sarvam STT returned an unexpected response format.") from exc

    if not isinstance(transcript, str) or not transcript.strip():
        logger.warning("Sarvam STT parse failure: category=empty_transcript")
        raise SarvamMalformedResponseError("No speech could be recognized in the recording.")

    raw_lang = payload.get("language_code")
    detected_language = (
        raw_lang.strip()
        if isinstance(raw_lang, str) and raw_lang.strip() and raw_lang.strip().lower() != "unknown"
        else None
    )
    return transcript.strip(), detected_language


import base64

SUPPORTED_TTS_LANGUAGES: dict[str, str] = {
    "te-IN": "Telugu",
    "en-IN": "English",
    "hi-IN": "Hindi",
    "ta-IN": "Tamil",
    "kn-IN": "Kannada",
    "ml-IN": "Malayalam",
    "bn-IN": "Bengali",
    "mr-IN": "Marathi",
    "gu-IN": "Gujarati",
    "pa-IN": "Punjabi",
    "or-IN": "Odia",
}


def detect_tts_language(text: str) -> str:
    """Detect BCP-47 language code from Unicode script ranges without translating."""
    counts: dict[str, int] = {}
    for ch in text:
        code = ord(ch)
        if 0x0C00 <= code <= 0x0C7F:
            counts["te-IN"] = counts.get("te-IN", 0) + 1
        elif 0x0900 <= code <= 0x097F:
            counts["hi-IN"] = counts.get("hi-IN", 0) + 1
        elif 0x0B80 <= code <= 0x0BFF:
            counts["ta-IN"] = counts.get("ta-IN", 0) + 1
        elif 0x0C80 <= code <= 0x0CFF:
            counts["kn-IN"] = counts.get("kn-IN", 0) + 1
        elif 0x0D00 <= code <= 0x0D7F:
            counts["ml-IN"] = counts.get("ml-IN", 0) + 1
        elif 0x0980 <= code <= 0x09FF:
            counts["bn-IN"] = counts.get("bn-IN", 0) + 1
        elif 0x0A80 <= code <= 0x0AFF:
            counts["gu-IN"] = counts.get("gu-IN", 0) + 1
        elif 0x0A00 <= code <= 0x0A7F:
            counts["pa-IN"] = counts.get("pa-IN", 0) + 1
        elif 0x0B00 <= code <= 0x0B7F:
            counts["or-IN"] = counts.get("or-IN", 0) + 1
        elif (65 <= code <= 90) or (97 <= code <= 122):
            counts["en-IN"] = counts.get("en-IN", 0) + 1

    if not counts:
        return "en-IN"
    return max(counts.items(), key=lambda item: item[1])[0]


async def call_sarvam_tts(
    text: str,
    language_code: str,
    *,
    speaker: str | None = None,
) -> bytes:
    """
    Synthesize speech via Sarvam AI Text-to-Speech API and return decoded WAV bytes.
    Never logs message text or API keys.
    """
    settings = get_settings()
    if not settings.sarvam_api_key:
        raise SarvamConfigError("SARVAM_API_KEY is not configured on the backend.")

    if language_code not in SUPPORTED_TTS_LANGUAGES:
        raise ValueError(f"Unsupported TTS language code: {language_code}")

    chosen_speaker = speaker or settings.sarvam_tts_speaker
    headers = {
        "api-subscription-key": settings.sarvam_api_key,
        "Content-Type": "application/json",
    }
    payload = {
        "text": text,
        "target_language_code": language_code,
        "model": settings.sarvam_tts_model,
        "speaker": chosen_speaker,
        "output_audio_codec": "wav",
    }

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(settings.sarvam_tts_url, headers=headers, json=payload)
    except httpx.TimeoutException as exc:
        logger.warning("Sarvam TTS timeout: model=%s", settings.sarvam_tts_model)
        raise SarvamTimeoutError("Sarvam TTS timed out while generating audio. Please try again.") from exc
    except httpx.RequestError as exc:
        logger.error("Sarvam TTS transport error: model=%s err=%s", settings.sarvam_tts_model, type(exc).__name__)
        raise SarvamAPIError(f"Could not reach Sarvam TTS: {exc}") from exc

    logger.info("Sarvam TTS HTTP response: status=%d model=%s lang=%s", response.status_code, settings.sarvam_tts_model, language_code)

    if response.status_code == 429:
        raise SarvamRateLimitError("Sarvam TTS rate limit reached. Please wait a moment and retry.")

    if response.status_code >= 400:
        detail = response.text[:300]
        try:
            err_json = response.json()
            if isinstance(err_json, dict):
                detail = str(err_json.get("message") or err_json.get("detail") or err_json.get("error") or detail)
        except Exception:
            pass
        raise SarvamAPIError(f"Sarvam TTS returned {response.status_code}: {detail}")

    try:
        data = response.json()
        audios = data.get("audios")
        if not isinstance(audios, list) or not audios or not isinstance(audios[0], str):
            raise ValueError("Missing audios[0]")
        audio_bytes = base64.b64decode(audios[0], validate=True)
    except Exception as exc:
        logger.warning("Sarvam TTS parse failure: category=malformed_audio")
        raise SarvamMalformedResponseError("Sarvam TTS returned malformed audio data.") from exc

    if len(audio_bytes) < 12:
        logger.warning("Sarvam TTS parse failure: category=empty_audio")
        raise SarvamMalformedResponseError("Sarvam TTS returned empty audio data.")

    return audio_bytes


SUPPORTED_TRANSLATION_LANGUAGES: dict[str, str] = {
    "en-IN": "English",
    "te-IN": "Telugu",
    "hi-IN": "Hindi",
    "ta-IN": "Tamil",
    "kn-IN": "Kannada",
    "ml-IN": "Malayalam",
    "bn-IN": "Bengali",
    "mr-IN": "Marathi",
    "gu-IN": "Gujarati",
    "pa-IN": "Punjabi",
    "od-IN": "Odia",
}


def normalize_translation_language(code: str) -> str:
    cleaned = code.strip()
    if cleaned == "or-IN":
        return "od-IN"
    return cleaned


async def call_sarvam_translate(
    text: str,
    target_language: str,
    *,
    source_language: str = "auto",
) -> tuple[str, str]:
    """
    Translate text via Sarvam AI Translate API and return (translated_text, source_language_code).
    Never logs private message text or API keys.
    """
    settings = get_settings()
    if not settings.sarvam_api_key:
        raise SarvamConfigError("SARVAM_API_KEY is not configured on the backend.")

    normalized_target = normalize_translation_language(target_language)
    if normalized_target not in SUPPORTED_TRANSLATION_LANGUAGES:
        raise ValueError(f"Unsupported translation target language: {target_language}")

    headers = {
        "api-subscription-key": settings.sarvam_api_key,
        "Content-Type": "application/json",
    }
    mode = "formal" if settings.sarvam_translate_model.startswith("sarvam-translate") else "modern-colloquial"
    payload = {
        "input": text,
        "source_language_code": source_language,
        "target_language_code": normalized_target,
        "model": settings.sarvam_translate_model,
        "mode": mode,
    }

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(settings.sarvam_translate_url, headers=headers, json=payload)
    except httpx.TimeoutException as exc:
        logger.warning("Sarvam Translate timeout: model=%s", settings.sarvam_translate_model)
        raise SarvamTimeoutError("Sarvam Translate timed out. Please try again.") from exc
    except httpx.RequestError as exc:
        logger.error("Sarvam Translate transport error: model=%s err=%s", settings.sarvam_translate_model, type(exc).__name__)
        raise SarvamAPIError(f"Could not reach Sarvam Translate: {exc}") from exc

    logger.info(
        "Sarvam Translate HTTP response: status=%d model=%s target=%s",
        response.status_code,
        settings.sarvam_translate_model,
        normalized_target,
    )

    if response.status_code == 429:
        raise SarvamRateLimitError("Sarvam Translate rate limit reached. Please wait a moment and retry.")

    if response.status_code >= 400:
        detail = response.text[:300]
        try:
            err_json = response.json()
            if isinstance(err_json, dict):
                detail = str(err_json.get("message") or err_json.get("detail") or err_json.get("error") or detail)
        except Exception:
            pass
        raise SarvamAPIError(f"Sarvam Translate returned {response.status_code}: {detail}")

    try:
        data = response.json()
        translated = data.get("translated_text")
        detected_source = data.get("source_language_code") or source_language
    except (ValueError, AttributeError) as exc:
        logger.warning("Sarvam Translate parse failure: category=invalid_json")
        raise SarvamMalformedResponseError("Sarvam Translate returned an unexpected response format.") from exc

    if not isinstance(translated, str) or not translated.strip():
        logger.warning("Sarvam Translate parse failure: category=empty_translation")
        raise SarvamMalformedResponseError("Sarvam Translate returned an empty translation.")

    return translated.strip(), str(detected_source)
