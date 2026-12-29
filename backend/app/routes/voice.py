import os
import tempfile
import time
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel

from app.auth import AuthenticatedUser, get_current_user
from app.services.sarvam import (
    SarvamAPIError,
    SarvamConfigError,
    SarvamMalformedResponseError,
    SarvamRateLimitError,
    SarvamTimeoutError,
    call_sarvam_stt,
)

router = APIRouter(prefix="/api/voice", tags=["voice"])

MAX_AUDIO_BYTES = 10 * 1024 * 1024  # 10 MB
RATE_LIMIT_MAX_REQUESTS = 15
RATE_LIMIT_WINDOW_SECONDS = 60.0

ALLOWED_AUDIO_MIME_TYPES: dict[str, str] = {
    "audio/webm": ".webm",
    "audio/ogg": ".ogg",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/wave": ".wav",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
    "audio/mp4": ".m4a",
    "audio/m4a": ".m4a",
    "audio/x-m4a": ".m4a",
    "audio/aac": ".aac",
    "audio/flac": ".flac",
}

_user_request_timestamps: dict[str, deque[float]] = defaultdict(deque)


def reset_voice_rate_limit() -> None:
    """Clear in-memory per-user rate limit state (intended for tests)."""
    _user_request_timestamps.clear()


def _enforce_rate_limit(user_id: str) -> None:
    now = time.monotonic()
    window = _user_request_timestamps[user_id]
    while window and now - window[0] > RATE_LIMIT_WINDOW_SECONDS:
        window.popleft()
    if len(window) >= RATE_LIMIT_MAX_REQUESTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many voice transcription requests. Please wait a minute and try again.",
        )
    window.append(now)


class TranscribeResponse(BaseModel):
    transcribed_text: str
    detected_language: str | None = None
    status: str = "ok"


@router.post("/transcribe", response_model=TranscribeResponse)
async def transcribe_voice(
    file: UploadFile = File(...),
    duration_sec: float | None = Form(default=None),
    language_code: str = Form(default="unknown"),
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> TranscribeResponse:
    """Transcribe an uploaded audio recording using Sarvam STT without storing audio."""
    _enforce_rate_limit(current_user.id)

    if duration_sec is not None and (duration_sec <= 0 or duration_sec > 35):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Recording duration must be between 1 and 30 seconds.",
        )

    raw_mime = (file.content_type or "").split(";", 1)[0].strip().lower()
    if raw_mime not in ALLOWED_AUDIO_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Unsupported audio format '{raw_mime or 'unknown'}'. Supported formats: WebM, OGG, WAV, MP3, MP4/M4A, AAC, FLAC.",
        )

    audio_bytes = await file.read(MAX_AUDIO_BYTES + 1)
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="Audio file exceeds the 10 MB size limit.",
        )
    if len(audio_bytes) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Recorded audio file is empty.",
        )

    suffix = ALLOWED_AUDIO_MIME_TYPES[raw_mime]
    safe_filename = f"voice{suffix}"
    tmp_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            tmp.write(audio_bytes)
            tmp_path = tmp.name

        with open(tmp_path, "rb") as handle:
            validated_bytes = handle.read()

        transcript, detected_language = await call_sarvam_stt(
            validated_bytes,
            safe_filename,
            raw_mime,
            language_code=language_code.strip() or "unknown",
        )
        return TranscribeResponse(
            transcribed_text=transcript,
            detected_language=detected_language,
            status="ok",
        )
    except SarvamConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except SarvamRateLimitError as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)) from exc
    except SarvamTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except SarvamMalformedResponseError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    except SarvamAPIError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


import hashlib
from collections import OrderedDict
from fastapi import Response
from postgrest.exceptions import APIError
from supabase import Client
from app.config import get_settings
from app.services.sarvam import (
    LANGUAGE_CAPABILITY_REGISTRY,
    SUPPORTED_TRANSLATION_LANGUAGES,
    SUPPORTED_TTS_LANGUAGES,
    call_sarvam_translate,
    call_sarvam_tts,
    detect_tts_language,
    is_likely_same_language,
    normalize_language_code,
    normalize_translation_language,
)
from app.supabase_client import get_supabase_admin
import base64

MAX_TTS_CHARS = 2500
MAX_TTS_CACHE_ITEMS = 100
_tts_audio_cache: OrderedDict[tuple[str, str, str, str, str], bytes] = OrderedDict()


def reset_tts_cache() -> None:
    """Clear in-memory TTS audio cache (intended for tests)."""
    _tts_audio_cache.clear()


class SynthesizeRequest(BaseModel):
    message_id: str
    text: str | None = None
    language_code: str | None = None
    target_language: str | None = None


@router.post("/synthesize")
async def synthesize_voice(
    payload: SynthesizeRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> Response:
    """
    Generate speech (WAV) for an authorized message.
    - When `target_language` is supplied and differs from the message's language,
      translates FIRST (cached, strictly authorized) and synthesizes the TRANSLATED
      text with the matching `target_language` voice code.
    - Otherwise synthesizes the original message in its detected/requested language.
    """
    _enforce_rate_limit(current_user.id)

    try:
        msg_res = (
            supabase.table("messages")
            .select("id, conversation_id, content")
            .eq("id", payload.message_id)
            .limit(1)
            .execute()
        )
    except APIError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Messaging database is unavailable.",
        ) from exc

    if not msg_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")

    msg_row = msg_res.data[0]
    part_res = (
        supabase.table("conversation_participants")
        .select("user_id")
        .eq("conversation_id", msg_row["conversation_id"])
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )
    if not part_res.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this message.",
        )

    authoritative_text = (msg_row.get("content") or "").strip()
    if payload.text is not None and not payload.target_language and payload.text.strip() != authoritative_text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Submitted text does not match the authorized message content.",
        )

    if not authoritative_text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Message has no text to synthesize.",
        )
    if len(authoritative_text) > MAX_TTS_CHARS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Message exceeds the {MAX_TTS_CHARS}-character TTS limit.",
        )

    settings = get_settings()
    orig_lang = detect_tts_language(authoritative_text)
    text_to_speak = authoritative_text
    audio_mode = "original"
    translated_b64: str | None = None

    raw_target = (payload.target_language or "").strip()
    if raw_target and raw_target.lower() != "auto":
        norm_target = normalize_language_code(raw_target)
        if norm_target not in SUPPORTED_TTS_LANGUAGES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Spoken playback is not currently supported for '{raw_target}'. Try English or Hindi audio.",
            )
        if not is_likely_same_language(authoritative_text, norm_target):
            # Translate FIRST so we NEVER synthesize the original English when Telugu playback was requested
            orig_hash = hashlib.sha256(authoritative_text.encode("utf-8")).hexdigest()
            tr_key = (
                msg_row["id"],
                orig_hash,
                orig_lang,
                norm_target,
                "auto-route",
            )
            if tr_key in _translation_cache:
                _translation_cache.move_to_end(tr_key)
                translated_text, detected_source = _translation_cache[tr_key]
            else:
                try:
                    translated_text, detected_source = await call_sarvam_translate(
                        authoritative_text,
                        norm_target,
                        source_language="auto",
                    )
                except SarvamConfigError as exc:
                    raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
                except SarvamRateLimitError as exc:
                    raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)) from exc
                except SarvamTimeoutError as exc:
                    raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
                except SarvamMalformedResponseError as exc:
                    raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
                except SarvamAPIError as exc:
                    raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
                _translation_cache[tr_key] = (translated_text, detected_source)
                if len(_translation_cache) > MAX_TRANSLATION_CACHE_ITEMS:
                    _translation_cache.popitem(last=False)

            text_to_speak = translated_text
            orig_lang = detected_source
            audio_mode = "translated"
            translated_b64 = base64.urlsafe_b64encode(translated_text.encode("utf-8")).decode("ascii")
        resolved_lang = norm_target
    else:
        requested_lang = (payload.language_code or "").strip()
        if not requested_lang or requested_lang.lower() == "auto":
            resolved_lang = normalize_language_code(orig_lang)
        else:
            norm_req = normalize_language_code(requested_lang)
            if norm_req in SUPPORTED_TTS_LANGUAGES:
                resolved_lang = norm_req
            else:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"Unsupported TTS language '{requested_lang}'.",
                )

    if resolved_lang not in SUPPORTED_TTS_LANGUAGES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Spoken playback is not currently supported for '{resolved_lang}'.",
        )

    text_hash = hashlib.sha256(text_to_speak.encode("utf-8")).hexdigest()
    cache_key = (
        msg_row["id"],
        text_hash,
        resolved_lang,
        settings.sarvam_tts_model,
        settings.sarvam_tts_speaker,
    )

    resp_headers = {
        "X-Detected-Language": resolved_lang,
        "X-Synthesized-Language": resolved_lang,
        "X-Original-Language": orig_lang,
        "X-Audio-Mode": audio_mode,
        "Access-Control-Expose-Headers": "X-Detected-Language, X-Synthesized-Language, X-Original-Language, X-Audio-Mode, X-TTS-Cache, X-Translated-Text-B64",
    }
    if translated_b64:
        resp_headers["X-Translated-Text-B64"] = translated_b64

    if cache_key in _tts_audio_cache:
        _tts_audio_cache.move_to_end(cache_key)
        resp_headers["X-TTS-Cache"] = "HIT"
        return Response(content=_tts_audio_cache[cache_key], media_type="audio/wav", headers=resp_headers)

    try:
        audio_bytes = await call_sarvam_tts(text_to_speak, resolved_lang)
    except SarvamConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except SarvamRateLimitError as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)) from exc
    except SarvamTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except SarvamMalformedResponseError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    except SarvamAPIError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    _tts_audio_cache[cache_key] = audio_bytes
    if len(_tts_audio_cache) > MAX_TTS_CACHE_ITEMS:
        _tts_audio_cache.popitem(last=False)

    resp_headers["X-TTS-Cache"] = "MISS"
    return Response(content=audio_bytes, media_type="audio/wav", headers=resp_headers)


MAX_TRANSLATION_CACHE_ITEMS = 200
_translation_cache: OrderedDict[tuple[str, str, str, str, str], tuple[str, str]] = OrderedDict()


def reset_translation_cache() -> None:
    """Clear in-memory translation cache (intended for tests)."""
    _translation_cache.clear()


class TranslateRequest(BaseModel):
    message_id: str
    target_language: str


class TranslateResponse(BaseModel):
    message_id: str
    original_text: str
    original_language: str
    translated_text: str
    target_language: str
    skipped_same_language: bool = False
    status: str = "ok"


@router.post("/translate", response_model=TranslateResponse)
async def translate_message(
    payload: TranslateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> TranslateResponse:
    """
    Translate an authorized database message on demand into the requested target language.
    Skips unnecessary provider calls when already in the target language.
    Never modifies the original database message.
    """
    _enforce_rate_limit(current_user.id)

    norm_target = normalize_translation_language(payload.target_language)
    if norm_target not in SUPPORTED_TRANSLATION_LANGUAGES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unsupported target language '{payload.target_language}'.",
        )

    try:
        msg_res = (
            supabase.table("messages")
            .select("id, conversation_id, content")
            .eq("id", payload.message_id)
            .limit(1)
            .execute()
        )
    except APIError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Messaging database is unavailable.",
        ) from exc

    if not msg_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")

    msg_row = msg_res.data[0]
    part_res = (
        supabase.table("conversation_participants")
        .select("user_id")
        .eq("conversation_id", msg_row["conversation_id"])
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )
    if not part_res.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this message.",
        )

    original_text = (msg_row.get("content") or "").strip()
    if not original_text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Message has no text to translate.",
        )

    detected_hint = detect_tts_language(original_text)
    settings = get_settings()
    uses_st_v1 = (
        norm_target not in ("en-IN", "te-IN", "hi-IN", "ta-IN", "kn-IN", "ml-IN", "bn-IN", "mr-IN", "gu-IN", "pa-IN", "od-IN")
        or detected_hint not in ("en-IN", "te-IN", "hi-IN", "ta-IN", "kn-IN", "ml-IN", "bn-IN", "mr-IN", "gu-IN", "pa-IN", "od-IN")
        or (detected_hint != "en-IN" and norm_target != "en-IN")
        or "http://" in original_text.lower()
        or "https://" in original_text.lower()
    )
    max_chars = 2000 if (uses_st_v1 or settings.sarvam_translate_model.startswith("sarvam-translate")) else 1000
    if len(original_text) > max_chars:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Message exceeds the {max_chars}-character translation limit.",
        )

    if is_likely_same_language(original_text, norm_target):
        return TranslateResponse(
            message_id=msg_row["id"],
            original_text=original_text,
            original_language=detected_hint,
            translated_text=original_text,
            target_language=norm_target,
            skipped_same_language=True,
            status="ok",
        )

    text_hash = hashlib.sha256(original_text.encode("utf-8")).hexdigest()
    cache_key = (
        msg_row["id"],
        text_hash,
        detected_hint,
        norm_target,
        "auto-route",
    )

    if cache_key in _translation_cache:
        _translation_cache.move_to_end(cache_key)
        cached_translated, cached_source = _translation_cache[cache_key]
        return TranslateResponse(
            message_id=msg_row["id"],
            original_text=original_text,
            original_language=cached_source,
            translated_text=cached_translated,
            target_language=norm_target,
            status="ok",
        )

    try:
        translated_text, detected_source = await call_sarvam_translate(
            original_text,
            norm_target,
            source_language="auto",
        )
    except SarvamConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except SarvamRateLimitError as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)) from exc
    except SarvamTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except SarvamMalformedResponseError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    except SarvamAPIError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    _translation_cache[cache_key] = (translated_text, detected_source)
    if len(_translation_cache) > MAX_TRANSLATION_CACHE_ITEMS:
        _translation_cache.popitem(last=False)

    return TranslateResponse(
        message_id=msg_row["id"],
        original_text=original_text,
        original_language=detected_source,
        translated_text=translated_text,
        target_language=norm_target,
        status="ok",
    )


class SynthesizeTextRequest(BaseModel):
    text: str
    language_code: str | None = None
    context_key: str = "summary"


class TranslationFeedbackRequest(BaseModel):
    message_id: str
    target_language: str
    reason: str = "inaccurate"


def _normalize_tts_language(code: str) -> str:
    # Sarvam bulbul:v3 / bulbul:v4-flash require `od-IN` (NOT `or-IN`!)
    return normalize_language_code(code)


@router.get("/languages")
async def get_language_capabilities() -> dict:
    """
    Live-verified per-feature language capability registry for MyFamily.
    Reports detection, translation, STT, TTS, AI Companion, and Catch-Up support per language.
    """
    return {"languages": LANGUAGE_CAPABILITY_REGISTRY}


@router.post("/synthesize-text")
async def synthesize_arbitrary_text(
    payload: SynthesizeTextRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> Response:
    """
    Generate speech (WAV) for a translated message, Catch-Up summary, section highlight,
    or AI Companion response in the user's preferred language. Never logs text content.
    """
    _enforce_rate_limit(current_user.id)

    clean_text = payload.text.strip()
    if not clean_text:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Text is required for speech synthesis.")
    if len(clean_text) > MAX_TTS_CHARS:
        clean_text = clean_text[:MAX_TTS_CHARS]

    requested_lang = _normalize_tts_language(payload.language_code or "")
    if not requested_lang or requested_lang.lower() == "auto":
        resolved_lang = detect_tts_language(clean_text)
    elif requested_lang in SUPPORTED_TTS_LANGUAGES:
        resolved_lang = requested_lang
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Speech synthesis is not currently supported for '{payload.language_code}'.",
        )

    settings = get_settings()
    text_hash = hashlib.sha256(clean_text.encode("utf-8")).hexdigest()
    cache_key = (
        f"txt:{current_user.id}:{payload.context_key[:24]}",
        text_hash,
        resolved_lang,
        settings.sarvam_tts_model,
        settings.sarvam_tts_speaker,
    )

    if cache_key in _tts_audio_cache:
        _tts_audio_cache.move_to_end(cache_key)
        return Response(
            content=_tts_audio_cache[cache_key],
            media_type="audio/wav",
            headers={"X-Detected-Language": resolved_lang, "X-TTS-Cache": "HIT"},
        )

    try:
        audio_bytes = await call_sarvam_tts(clean_text, resolved_lang)
    except SarvamConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except SarvamRateLimitError as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)) from exc
    except SarvamTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except SarvamMalformedResponseError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    except SarvamAPIError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    _tts_audio_cache[cache_key] = audio_bytes
    if len(_tts_audio_cache) > MAX_TTS_CACHE_ITEMS:
        _tts_audio_cache.popitem(last=False)

    return Response(
        content=audio_bytes,
        media_type="audio/wav",
        headers={"X-Detected-Language": resolved_lang, "X-TTS-Cache": "MISS"},
    )


@router.post("/translate-feedback")
async def report_translation_feedback(
    payload: TranslationFeedbackRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, str]:
    """Accept lightweight feedback when a user reports an inaccurate translation (no private text logged)."""
    _enforce_rate_limit(current_user.id)
    import logging

    logging.getLogger(__name__).info(
        "Translation feedback received: user=%s target=%s reason=%s",
        current_user.id,
        payload.target_language[:12],
        payload.reason[:40],
    )
    return {"status": "received"}
