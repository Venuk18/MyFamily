import os
from functools import lru_cache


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


@lru_cache
def get_settings() -> Settings:
    return Settings()
