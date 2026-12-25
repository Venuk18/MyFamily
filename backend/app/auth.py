from dataclasses import dataclass

from fastapi import Depends, Header, HTTPException, status
from supabase import Client

from app.supabase_client import get_supabase_admin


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

    return AuthenticatedUser(id=user.id, email=email, full_name=full_name)
