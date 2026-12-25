from fastapi import APIRouter, Depends, HTTPException, status
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.schemas import ProfileResponse, ProfileUpdateRequest
from app.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/profiles", tags=["profiles"])


@router.get("/me", response_model=ProfileResponse)
async def get_my_profile(
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ProfileResponse:
    """Return the authenticated user's profile."""
    result = (
        supabase.table("profiles")
        .select("id, email, full_name, avatar_url, created_at")
        .eq("id", current_user.id)
        .limit(1)
        .execute()
    )
    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile not found.",
        )
    row = result.data[0]
    return ProfileResponse(**row)


@router.patch("/me", response_model=ProfileResponse)
async def update_my_profile(
    payload: ProfileUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ProfileResponse:
    """Update the authenticated user's profile."""
    updates: dict[str, str | None] = {"full_name": payload.full_name.strip()}
    if payload.avatar_url is not None:
        updates["avatar_url"] = payload.avatar_url.strip() or None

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
