from fastapi import HTTPException, status
from supabase import Client, create_client

from app.config import get_settings

_supabase_admin: Client | None = None


def get_supabase_admin() -> Client:
    """Return a backend-only Supabase client using the service role key."""
    global _supabase_admin
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_service_role_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase backend credentials are not configured.",
        )
    if _supabase_admin is None:
        _supabase_admin = create_client(
            settings.supabase_url,
            settings.supabase_service_role_key,
        )
    return _supabase_admin
