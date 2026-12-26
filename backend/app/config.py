import os
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

# Load root .env if present (does not override already-set environment variables)
_ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"
if _ROOT_ENV.exists():
    load_dotenv(_ROOT_ENV, override=False)


class Settings:
    """Application settings loaded from environment variables."""

    @property
    def app_env(self) -> str:
        return os.getenv("APP_ENV", "development")

    @property
    def frontend_origin(self) -> str:
        return os.getenv("FRONTEND_ORIGIN", "http://localhost:5173")

    @property
    def supabase_url(self) -> str:
        return os.getenv("SUPABASE_URL", "").strip()

    @property
    def supabase_anon_key(self) -> str:
        return os.getenv("SUPABASE_ANON_KEY", "").strip()

    @property
    def supabase_service_role_key(self) -> str:
        return os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()

    @property
    def sarvam_api_key(self) -> str:
        return os.getenv("SARVAM_API_KEY", "").strip()

    @property
    def sarvam_chat_model(self) -> str:
        return os.getenv("SARVAM_CHAT_MODEL", "sarvam-105b-conversations").strip() or "sarvam-105b-conversations"

    @property
    def sarvam_api_url(self) -> str:
        return os.getenv("SARVAM_API_URL", "https://api.sarvam.ai/v2/chat/completions").strip()

    @property
    def sarvam_stt_model(self) -> str:
        return os.getenv("SARVAM_STT_MODEL", "saaras:v4").strip() or "saaras:v4"

    @property
    def sarvam_stt_url(self) -> str:
        return os.getenv("SARVAM_STT_URL", "https://api.sarvam.ai/speech-to-text").strip()

    @property
    def sarvam_tts_model(self) -> str:
        return os.getenv("SARVAM_TTS_MODEL", "bulbul:v4-flash").strip() or "bulbul:v4-flash"

    @property
    def sarvam_tts_speaker(self) -> str:
        return os.getenv("SARVAM_TTS_SPEAKER", "simran_en_customer").strip() or "simran_en_customer"

    @property
    def sarvam_tts_url(self) -> str:
        return os.getenv("SARVAM_TTS_URL", "https://api.sarvam.ai/text-to-speech").strip()

    @property
    def sarvam_translate_model(self) -> str:
        return os.getenv("SARVAM_TRANSLATE_MODEL", "mayura:v1").strip() or "mayura:v1"

    @property
    def sarvam_translate_url(self) -> str:
        return os.getenv("SARVAM_TRANSLATE_URL", "https://api.sarvam.ai/translate").strip()


@lru_cache
def get_settings() -> Settings:
    return Settings()
