from typing import Literal

from pydantic import BaseModel, Field

FamilyRole = Literal["owner", "admin", "member"]
InviteRole = Literal["admin", "member"]
GroupKind = Literal["family", "friends"]


class ProfileResponse(BaseModel):
    id: str
    email: str
    username: str | None = None
    full_name: str
    avatar_url: str | None = None
    preferred_language: str = "en-IN"
    is_demo_account: bool = False
    created_at: str | None = None


class ProfileUpdateRequest(BaseModel):
    full_name: str = Field(min_length=1, max_length=100)
    username: str | None = Field(default=None, min_length=3, max_length=30)
    avatar_url: str | None = Field(default=None, max_length=500)
    preferred_language: str | None = Field(default=None, min_length=2, max_length=16)


class FamilyCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    kind: GroupKind = "family"
    description: str = Field(default="", max_length=300)
    image_url: str | None = Field(default=None, max_length=500)


class FamilyUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=300)
    image_url: str | None = Field(default=None, max_length=500)


class FamilyResponse(BaseModel):
    id: str
    name: str
    kind: GroupKind = "family"
    description: str = ""
    image_url: str | None = None
    created_by: str
    role: FamilyRole
    member_count: int
    created_at: str | None = None


class FamilyMemberResponse(BaseModel):
    id: str
    family_id: str
    user_id: str
    role: FamilyRole
    joined_at: str | None = None
    full_name: str
    email: str
    avatar_url: str | None = None


class UpdateMemberRoleRequest(BaseModel):
    role: InviteRole


class InvitationCreateRequest(BaseModel):
    email: str | None = Field(default=None, max_length=254)
    role: InviteRole = "member"
    expires_in_days: int = Field(default=7, ge=1, le=30)


class InvitationSummaryResponse(BaseModel):
    id: str
    family_id: str
    email: str | None = None
    role: InviteRole
    status: str
    expires_at: str
    created_at: str | None = None


class InvitationCreateResponse(InvitationSummaryResponse):
    invite_token: str
    invite_url: str


class InvitationPreviewResponse(BaseModel):
    family_id: str
    family_name: str
    role: InviteRole
    email: str | None = None
    expires_at: str


class JoinFamilyRequest(BaseModel):
    token: str = Field(min_length=10, max_length=256)


class JoinFamilyResponse(BaseModel):
    family_id: str
    family_name: str
    role: FamilyRole
    already_member: bool = False
