import hashlib
import logging
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from postgrest.exceptions import APIError
from supabase import Client

logger = logging.getLogger(__name__)

from app.auth import AuthenticatedUser, get_current_user
from app.config import get_settings
from app.schemas import (
    FamilyCreateRequest,
    FamilyMemberResponse,
    FamilyResponse,
    FamilyUpdateRequest,
    InvitationCreateRequest,
    InvitationCreateResponse,
    InvitationSummaryResponse,
    UpdateMemberRoleRequest,
)
from app.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/families", tags=["families"])


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _raise_for_family_db_error(exc: APIError) -> None:
    code = getattr(exc, "code", None)
    message = getattr(exc, "message", str(exc))
    logger.error("Supabase families database error (code=%s): %s", code, message)
    if code in ("PGRST204", "PGRST205", "42P01", "42703"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Database schema is not up to date. Run migration "
                "004_groups_and_messaging.sql in Supabase SQL Editor."
            ),
        ) from exc
    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"Database query failed: {message}",
    ) from exc


def _get_membership(supabase: Client, family_id: str, user_id: str) -> dict | None:
    result = (
        supabase.table("family_members")
        .select("id, family_id, user_id, role, joined_at")
        .eq("family_id", family_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    return result.data[0] if result.data else None


def _require_family_member(supabase: Client, family_id: str, user_id: str) -> dict:
    membership = _get_membership(supabase, family_id, user_id)
    if not membership:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this family.",
        )
    return membership


def _require_family_admin(supabase: Client, family_id: str, user_id: str) -> dict:
    membership = _require_family_member(supabase, family_id, user_id)
    if membership.get("role") not in ("owner", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only family owners or admins can perform this action.",
        )
    return membership


@router.get("", response_model=list[FamilyResponse])
async def list_my_families(
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[FamilyResponse]:
    """List all families the authenticated user belongs to."""
    memberships = (
        supabase.table("family_members")
        .select("family_id, role")
        .eq("user_id", current_user.id)
        .execute()
    )
    if not memberships.data:
        return []

    role_by_family = {row["family_id"]: row["role"] for row in memberships.data}
    family_ids = list(role_by_family.keys())

    try:
        families_res = (
            supabase.table("families")
            .select("id, name, kind, description, image_url, created_by, created_at")
            .in_("id", family_ids)
            .order("created_at")
            .execute()
        )
    except APIError as exc:
        _raise_for_family_db_error(exc)
    all_members_res = (
        supabase.table("family_members")
        .select("family_id")
        .in_("family_id", family_ids)
        .execute()
    )
    counts: dict[str, int] = {}
    for row in all_members_res.data or []:
        fid = row["family_id"]
        counts[fid] = counts.get(fid, 0) + 1

    return [
        FamilyResponse(
            id=fam["id"],
            name=fam["name"],
            kind=fam.get("kind") or "family",
            description=fam.get("description") or "",
            image_url=fam.get("image_url"),
            created_by=fam["created_by"],
            role=role_by_family[fam["id"]],
            member_count=counts.get(fam["id"], 1),
            created_at=fam.get("created_at"),
        )
        for fam in (families_res.data or [])
    ]


@router.post("", response_model=FamilyResponse, status_code=status.HTTP_201_CREATED)
async def create_family(
    payload: FamilyCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> FamilyResponse:
    """Create a new family or friends group and assign the authenticated user as owner."""
    family_name = payload.name.strip()
    if not family_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Family name cannot be empty.",
        )

    insert_data: dict[str, str | None] = {
        "name": family_name,
        "kind": payload.kind,
        "description": payload.description.strip(),
        "created_by": current_user.id,
    }
    if payload.image_url and payload.image_url.strip():
        insert_data["image_url"] = payload.image_url.strip()

    try:
        family_res = supabase.table("families").insert(insert_data).execute()
    except APIError as exc:
        _raise_for_family_db_error(exc)
    if not family_res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create family.",
        )
    family = family_res.data[0]

    supabase.table("family_members").insert(
        {
            "family_id": family["id"],
            "user_id": current_user.id,
            "role": "owner",
        }
    ).execute()

    return FamilyResponse(
        id=family["id"],
        name=family["name"],
        kind=family.get("kind") or payload.kind,
        description=family.get("description") or "",
        image_url=family.get("image_url"),
        created_by=family["created_by"],
        role="owner",
        member_count=1,
        created_at=family.get("created_at"),
    )


@router.patch("/{family_id}", response_model=FamilyResponse)
async def update_family_settings(
    family_id: str,
    payload: FamilyUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> FamilyResponse:
    """Update family name, description, or image (owners and admins only)."""
    actor = _require_family_admin(supabase, family_id, current_user.id)

    updates: dict[str, str | None] = {}
    if payload.name is not None:
        trimmed = payload.name.strip()
        if not trimmed:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Family name cannot be empty.",
            )
        updates["name"] = trimmed
    if payload.description is not None:
        updates["description"] = payload.description.strip()
    if payload.image_url is not None:
        updates["image_url"] = payload.image_url.strip() or None

    if not updates:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No family settings fields provided to update.",
        )

    res = supabase.table("families").update(updates).eq("id", family_id).execute()
    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family not found.",
        )
    fam = res.data[0]
    members_res = (
        supabase.table("family_members")
        .select("id")
        .eq("family_id", family_id)
        .execute()
    )
    return FamilyResponse(
        id=fam["id"],
        name=fam["name"],
        description=fam.get("description") or "",
        image_url=fam.get("image_url"),
        created_by=fam["created_by"],
        role=actor["role"],
        member_count=len(members_res.data or []),
        created_at=fam.get("created_at"),
    )


@router.get("/{family_id}/members", response_model=list[FamilyMemberResponse])
async def list_family_members(
    family_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[FamilyMemberResponse]:
    """List members and roles for a family the user belongs to."""
    _require_family_member(supabase, family_id, current_user.id)

    members_res = (
        supabase.table("family_members")
        .select("id, family_id, user_id, role, joined_at")
        .eq("family_id", family_id)
        .order("joined_at")
        .execute()
    )
    member_rows = members_res.data or []
    if not member_rows:
        return []

    user_ids = [row["user_id"] for row in member_rows]
    profiles_res = (
        supabase.table("profiles")
        .select("id, email, full_name, avatar_url")
        .in_("id", user_ids)
        .execute()
    )
    profiles_by_id = {p["id"]: p for p in (profiles_res.data or [])}

    members: list[FamilyMemberResponse] = []
    for row in member_rows:
        profile = profiles_by_id.get(row["user_id"], {})
        members.append(
            FamilyMemberResponse(
                id=row["id"],
                family_id=row["family_id"],
                user_id=row["user_id"],
                role=row["role"],
                joined_at=row.get("joined_at"),
                full_name=profile.get("full_name") or profile.get("email") or "Family Member",
                email=profile.get("email") or "",
                avatar_url=profile.get("avatar_url"),
            )
        )
    return members


@router.patch("/{family_id}/members/{member_user_id}", response_model=FamilyMemberResponse)
async def update_member_role(
    family_id: str,
    member_user_id: str,
    payload: UpdateMemberRoleRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> FamilyMemberResponse:
    """Update a member's role (owner only)."""
    actor = _require_family_admin(supabase, family_id, current_user.id)
    if actor["role"] != "owner":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the family owner can change member roles.",
        )

    target = _get_membership(supabase, family_id, member_user_id)
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Member not found in this family.",
        )
    if target["role"] == "owner":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot change the role of the family owner.",
        )

    updated = (
        supabase.table("family_members")
        .update({"role": payload.role})
        .eq("family_id", family_id)
        .eq("user_id", member_user_id)
        .execute()
    )
    row = updated.data[0]
    profile_res = (
        supabase.table("profiles")
        .select("id, email, full_name, avatar_url")
        .eq("id", member_user_id)
        .limit(1)
        .execute()
    )
    profile = profile_res.data[0] if profile_res.data else {}
    return FamilyMemberResponse(
        id=row["id"],
        family_id=row["family_id"],
        user_id=row["user_id"],
        role=row["role"],
        joined_at=row.get("joined_at"),
        full_name=profile.get("full_name") or profile.get("email") or "Family Member",
        email=profile.get("email") or "",
        avatar_url=profile.get("avatar_url"),
    )


@router.delete("/{family_id}/members/{member_user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_family_member(
    family_id: str,
    member_user_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> None:
    """Remove a member from a family (or leave the family)."""
    actor = _require_family_member(supabase, family_id, current_user.id)
    target = _get_membership(supabase, family_id, member_user_id)
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Member not found in this family.",
        )

    if target["role"] == "owner":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The family owner cannot be removed from the family.",
        )

    is_self = member_user_id == current_user.id
    if not is_self:
        if actor["role"] == "member":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only owners or admins can remove other members.",
            )
        if actor["role"] == "admin" and target["role"] == "admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Admins cannot remove other admins.",
            )

    (
        supabase.table("family_members")
        .delete()
        .eq("family_id", family_id)
        .eq("user_id", member_user_id)
        .execute()
    )


@router.get("/{family_id}/invitations", response_model=list[InvitationSummaryResponse])
async def list_family_invitations(
    family_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[InvitationSummaryResponse]:
    """List invitations for a family (owners and admins only)."""
    _require_family_admin(supabase, family_id, current_user.id)

    res = (
        supabase.table("family_invitations")
        .select("id, family_id, email, role, status, expires_at, created_at")
        .eq("family_id", family_id)
        .order("created_at", desc=True)
        .execute()
    )
    return [InvitationSummaryResponse(**row) for row in (res.data or [])]


@router.post(
    "/{family_id}/invitations",
    response_model=InvitationCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_family_invitation(
    family_id: str,
    payload: InvitationCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> InvitationCreateResponse:
    """Create a secure, expiring invitation token for a family."""
    _require_family_admin(supabase, family_id, current_user.id)

    raw_token = secrets.token_urlsafe(32)
    token_hash = _hash_token(raw_token)
    expires_at = (datetime.now(timezone.utc) + timedelta(days=payload.expires_in_days)).isoformat()
    normalized_email = payload.email.strip().lower() if payload.email and payload.email.strip() else None

    res = (
        supabase.table("family_invitations")
        .insert(
            {
                "family_id": family_id,
                "invited_by": current_user.id,
                "email": normalized_email,
                "role": payload.role,
                "token_hash": token_hash,
                "status": "pending",
                "expires_at": expires_at,
            }
        )
        .execute()
    )
    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create invitation.",
        )

    row = res.data[0]
    frontend_origin = get_settings().frontend_origin.rstrip("/")
    invite_url = f"{frontend_origin}/join?token={raw_token}"

    return InvitationCreateResponse(
        id=row["id"],
        family_id=row["family_id"],
        email=row.get("email"),
        role=row["role"],
        status=row["status"],
        expires_at=row["expires_at"],
        created_at=row.get("created_at"),
        invite_token=raw_token,
        invite_url=invite_url,
    )


@router.delete("/{family_id}/invitations/{invitation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_family_invitation(
    family_id: str,
    invitation_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> None:
    """Revoke a pending family invitation (owners and admins only)."""
    _require_family_admin(supabase, family_id, current_user.id)

    res = (
        supabase.table("family_invitations")
        .update({"status": "revoked"})
        .eq("id", invitation_id)
        .eq("family_id", family_id)
        .eq("status", "pending")
        .execute()
    )
    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Pending invitation not found.",
        )
