from dataclasses import dataclass
import hashlib
import threading
import time

from fastapi import Depends, Header, HTTPException, status
from supabase import Client

from app.supabase_client import get_supabase_admin

_AUTH_CACHE_TTL_SECONDS = 60.0
_AUTH_CACHE_MAX_SIZE = 512
_auth_cache_lock = threading.Lock()
_auth_cache: dict[tuple[int, str], tuple[float, "AuthenticatedUser"]] = {}


def clear_auth_cache() -> None:
    """Clear the verified-token cache (for tests or credential rotation)."""
    with _auth_cache_lock:
        _auth_cache.clear()


@dataclass(frozen=True)
class AuthenticatedUser:
    """Verified user identity derived exclusively from a Supabase JWT."""

    id: str
    email: str
    full_name: str


def _extract_bearer_token(authorization: str | None) -> str:
    if not authorization:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Authorization header.",
        )
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Authorization header format. Expected Bearer token.",
        )
    return token.strip()


def get_current_user(
    authorization: str | None = Header(default=None),
    supabase: Client = Depends(get_supabase_admin),
) -> AuthenticatedUser:
    """Verify the Supabase access token and return the authenticated user."""
    token = _extract_bearer_token(authorization)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    cache_key = (id(supabase), token_hash)
    now = time.monotonic()

    with _auth_cache_lock:
        cached = _auth_cache.get(cache_key)
        if cached is not None:
            expires_at, cached_user = cached
            if now < expires_at:
                return cached_user
            _auth_cache.pop(cache_key, None)

    try:
        user_response = supabase.auth.get_user(token)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        ) from exc

    user = getattr(user_response, "user", None)
    if user is None or not getattr(user, "id", None):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        )

    metadata = getattr(user, "user_metadata", None) or {}
    full_name = str(metadata.get("full_name") or "").strip()
    username = str(metadata.get("username") or "").strip().lower() or None
    email = str(getattr(user, "email", None) or "").strip()

    # Ensure a profile record exists for this authenticated user.
    existing = (
        supabase.table("profiles")
        .select("id, email, full_name, username")
        .eq("id", user.id)
        .limit(1)
        .execute()
    )
    if not existing.data:
        insert_payload: dict[str, str] = {
            "id": user.id,
            "email": email,
            "full_name": full_name,
        }
        if username:
            insert_payload["username"] = username
        supabase.table("profiles").insert(insert_payload).execute()
    else:
        profile_row = existing.data[0]
        full_name = profile_row.get("full_name") or full_name
        email = profile_row.get("email") or email

    verified_user = AuthenticatedUser(id=user.id, email=email, full_name=full_name)
    with _auth_cache_lock:
        if len(_auth_cache) >= _AUTH_CACHE_MAX_SIZE:
            # Drop expired entries first, or oldest entry if still full
            expired_keys = [k for k, (exp, _) in _auth_cache.items() if now >= exp]
            for k in expired_keys:
                _auth_cache.pop(k, None)
            if len(_auth_cache) >= _AUTH_CACHE_MAX_SIZE:
                oldest_key = next(iter(_auth_cache))
                _auth_cache.pop(oldest_key, None)
        _auth_cache[cache_key] = (now + _AUTH_CACHE_TTL_SECONDS, verified_user)

    return verified_user
