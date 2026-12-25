import hashlib
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.schemas import InvitationPreviewResponse, JoinFamilyRequest, JoinFamilyResponse
from app.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/invitations", tags=["invitations"])


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.strip().encode("utf-8")).hexdigest()


def _load_valid_invitation(supabase: Client, raw_token: str) -> tuple[dict, dict]:
    token_hash = _hash_token(raw_token)
    inv_res = (
        supabase.table("family_invitations")
        .select("id, family_id, email, role, status, expires_at")
        .eq("token_hash", token_hash)
        .limit(1)
        .execute()
    )
    if not inv_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invitation not found or invalid.",
        )

    invitation = inv_res.data[0]
    if invitation["status"] != "pending":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"This invitation is no longer active (status: {invitation['status']}).",
        )

    expires_at = datetime.fromisoformat(invitation["expires_at"].replace("Z", "+00:00"))
    if expires_at <= datetime.now(timezone.utc):
        supabase.table("family_invitations").update({"status": "expired"}).eq("id", invitation["id"]).execute()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This invitation has expired.",
        )

    fam_res = (
        supabase.table("families")
        .select("id, name")
        .eq("id", invitation["family_id"])
        .limit(1)
        .execute()
    )
    if not fam_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="The family for this invitation no longer exists.",
        )

    return invitation, fam_res.data[0]


@router.get("/verify", response_model=InvitationPreviewResponse)
async def verify_invitation(
    token: str = Query(min_length=10, max_length=256),
    supabase: Client = Depends(get_supabase_admin),
) -> InvitationPreviewResponse:
    """Validate an invitation token on the server and return family preview details."""
    invitation, family = _load_valid_invitation(supabase, token)
    return InvitationPreviewResponse(
        family_id=family["id"],
        family_name=family["name"],
        role=invitation["role"],
        email=invitation.get("email"),
        expires_at=invitation["expires_at"],
    )


@router.post("/accept", response_model=JoinFamilyResponse)
async def accept_invitation(
    payload: JoinFamilyRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> JoinFamilyResponse:
    """Validate an invitation token and add the authenticated user to the family."""
    invitation, family = _load_valid_invitation(supabase, payload.token)

    invited_email = (invitation.get("email") or "").strip().lower()
    if invited_email and invited_email != current_user.email.lower():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This invitation was issued for a different email address.",
        )

    existing_member = (
        supabase.table("family_members")
        .select("id, role")
        .eq("family_id", family["id"])
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )
    if existing_member.data:
        return JoinFamilyResponse(
            family_id=family["id"],
            family_name=family["name"],
            role=existing_member.data[0]["role"],
            already_member=True,
        )

    supabase.table("family_members").insert(
        {
            "family_id": family["id"],
            "user_id": current_user.id,
            "role": invitation["role"],
        }
    ).execute()

    supabase.table("family_invitations").update(
        {
            "status": "accepted",
            "accepted_by": current_user.id,
            "accepted_at": datetime.now(timezone.utc).isoformat(),
        }
    ).eq("id", invitation["id"]).execute()

    return JoinFamilyResponse(
        family_id=family["id"],
        family_name=family["name"],
        role=invitation["role"],
        already_member=False,
    )
