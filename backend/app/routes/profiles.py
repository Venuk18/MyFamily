import re

from fastapi import APIRouter, Depends, HTTPException, Query, status
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.schemas import ProfileResponse, ProfileUpdateRequest
from app.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/profiles", tags=["profiles"])

USERNAME_PATTERN = re.compile(r"^[a-z0-9_]{3,30}$")


def _normalize_and_validate_username(raw_username: str) -> str:
    cleaned = raw_username.strip().lower()
    if not USERNAME_PATTERN.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Username must be 3-30 characters using lowercase letters, numbers, or underscores.",
        )
    return cleaned


@router.get("/check-username")
async def check_username_availability(
    username: str = Query(min_length=3, max_length=30),
    supabase: Client = Depends(get_supabase_admin),
) -> dict[str, bool | str]:
    """Validate username format and check availability."""
    normalized = _normalize_and_validate_username(username)
    existing = (
        supabase.table("profiles")
        .select("id")
        .eq("username", normalized)
        .limit(1)
        .execute()
    )
    return {"username": normalized, "available": not bool(existing.data)}


@router.get("/me", response_model=ProfileResponse)
async def get_my_profile(
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ProfileResponse:
    """Return the authenticated user's profile."""
    result = (
        supabase.table("profiles")
        .select("id, email, username, full_name, avatar_url, created_at")
        .eq("id", current_user.id)
        .limit(1)
        .execute()
    )
    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile not found.",
        )
    return ProfileResponse(**result.data[0])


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
    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile not found.",
        )
    return ProfileResponse(**result.data[0])
