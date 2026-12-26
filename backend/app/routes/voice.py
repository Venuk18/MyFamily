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
