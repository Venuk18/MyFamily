import os
import re

from fastapi import APIRouter, Depends, HTTPException, Query, status
from postgrest.exceptions import APIError
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.schemas import ProfileResponse, ProfileUpdateRequest
from app.services.sarvam import SUPPORTED_TRANSLATION_LANGUAGES, normalize_translation_language
from app.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/profiles", tags=["profiles"])

USERNAME_PATTERN = re.compile(r"^[a-z0-9_]{3,30}$")


def is_demo_account_eligible(profile_row: dict | None, email: str | None = None) -> bool:
    """
    Determine whether an authenticated user is a designated demo account.
    Controlled exclusively by backend database attribute or server allowlist env vars.
    """
    if profile_row and bool(profile_row.get("is_demo_account", False)):
        return True
    allowed_emails = {
        e.strip().lower()
        for e in os.getenv("DEMO_ALLOWED_EMAILS", "").split(",")
        if e.strip()
    }
    allowed_ids = {
        uid.strip()
        for uid in os.getenv("DEMO_ALLOWED_USER_IDS", "").split(",")
        if uid.strip()
    }
    row_id = str(profile_row.get("id") or "") if profile_row else ""
    row_email = (email or (profile_row.get("email") if profile_row else "") or "").strip().lower()
    return bool((row_id and row_id in allowed_ids) or (row_email and row_email in allowed_emails))


def _normalize_and_validate_username(raw_username: str) -> str:
    cleaned = raw_username.strip().lower()
    if not USERNAME_PATTERN.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Username must be 3-30 characters using lowercase letters, numbers, or underscores.",
        )
    return cleaned


def _raise_for_postgrest_error(exc: APIError) -> None:
    code = getattr(exc, "code", None)
    message = getattr(exc, "message", str(exc))
    if code in ("PGRST205", "42P01", "42703"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Database schema is not up to date. Run migrations "
                "001_profiles_and_families.sql, 002_rls_policies.sql, and "
                "003_usernames_and_family_settings.sql in Supabase SQL Editor."
            ),
        ) from exc
    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"Database query failed: {message}",
    ) from exc


@router.get("/check-username")
async def check_username_availability(
    username: str = Query(min_length=3, max_length=30),
    supabase: Client = Depends(get_supabase_admin),
) -> dict[str, bool | str]:
    """Validate username format and check availability against public.profiles."""
    normalized = _normalize_and_validate_username(username)
    try:
        existing = (
            supabase.table("profiles")
            .select("id")
            .eq("username", normalized)
            .limit(1)
            .execute()
        )
    except APIError as exc:
        _raise_for_postgrest_error(exc)
    return {"username": normalized, "available": not bool(existing.data)}


@router.get("/me", response_model=ProfileResponse)
async def get_my_profile(
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ProfileResponse:
    """Return the authenticated user's profile."""
    try:
        result = (
            supabase.table("profiles")
            .select("id, email, username, full_name, avatar_url, preferred_language, is_demo_account, created_at")
            .eq("id", current_user.id)
            .limit(1)
            .execute()
        )
    except APIError as exc:
        if getattr(exc, "code", None) in ("42703", "PGRST204"):
            result = (
                supabase.table("profiles")
                .select("id, email, username, full_name, avatar_url, created_at")
                .eq("id", current_user.id)
                .limit(1)
                .execute()
            )
        else:
            _raise_for_postgrest_error(exc)

    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile not found.",
        )
    row = dict(result.data[0])
    row.setdefault("preferred_language", "en-IN")
    row["is_demo_account"] = is_demo_account_eligible(row, current_user.email)
    return ProfileResponse(**row)


_UUID_PATTERN = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
    re.IGNORECASE,
)


@router.get("/lookup")
async def lookup_user_for_chat(
    user_id: str = Query(min_length=1, max_length=120),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict[str, str | bool | None]:
    """
    Look up a user by exact MyFamily User ID (or exact username) for starting a direct chat.
    Returns only non-sensitive public profile fields (never email).
    """
    cleaned = user_id.strip()
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Please enter a User ID.",
        )

    is_uuid = bool(_UUID_PATTERN.match(cleaned))
    is_username = bool(USERNAME_PATTERN.match(cleaned.lower()))
    if not is_uuid and not is_username and not cleaned.startswith("user-"):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid User ID format. Paste the user's exact MyFamily ID or username.",
        )

    try:
        if is_uuid or cleaned.startswith("user-"):
            res = (
                supabase.table("profiles")
                .select("id, username, full_name, avatar_url")
                .eq("id", cleaned)
                .limit(1)
                .execute()
            )
        else:
            res = (
                supabase.table("profiles")
                .select("id, username, full_name, avatar_url")
                .eq("username", cleaned.lower())
                .limit(1)
                .execute()
            )
    except APIError as exc:
        _raise_for_postgrest_error(exc)

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No MyFamily user found with that User ID.",
        )

    prof = res.data[0]
    return {
        "id": prof["id"],
        "username": prof.get("username"),
        "full_name": prof.get("full_name") or "MyFamily Member",
        "avatar_url": prof.get("avatar_url"),
        "is_self": prof["id"] == current_user.id,
    }


@router.patch("/me", response_model=ProfileResponse)
async def update_my_profile(
    payload: ProfileUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ProfileResponse:
    """Update the authenticated user's profile with server-side username uniqueness check."""
    updates: dict[str, str | None] = {"full_name": payload.full_name.strip()}
    if payload.avatar_url is not None:
        updates["avatar_url"] = payload.avatar_url.strip() or None
    if payload.preferred_language is not None:
        norm_lang = normalize_translation_language(payload.preferred_language)
        if norm_lang not in SUPPORTED_TRANSLATION_LANGUAGES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Unsupported preferred language '{payload.preferred_language}'.",
            )
        updates["preferred_language"] = norm_lang

    try:
        if payload.username is not None:
            normalized = _normalize_and_validate_username(payload.username)
            conflict = (
                supabase.table("profiles")
                .select("id")
                .eq("username", normalized)
                .limit(1)
                .execute()
            )
            if conflict.data and conflict.data[0]["id"] != current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="That username is already taken.",
                )
            updates["username"] = normalized

        result = (
            supabase.table("profiles")
            .update(updates)
            .eq("id", current_user.id)
            .execute()
        )
    except APIError as exc:
        _raise_for_postgrest_error(exc)

    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile not found.",
        )
    return ProfileResponse(**result.data[0])
