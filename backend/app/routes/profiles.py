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


def _read_metadata_preferred_language(supabase: Client, user_id: str) -> str | None:
    """Read preferred_language from auth.users.user_metadata as seamless fallback when migration 005 is pending."""
    try:
        admin_res = supabase.auth.admin.get_user_by_id(user_id)
        meta = getattr(getattr(admin_res, "user", None), "user_metadata", None) or {}
        raw = meta.get("preferred_language")
        if isinstance(raw, str) and raw.strip():
            norm = normalize_translation_language(raw)
            if norm in SUPPORTED_TRANSLATION_LANGUAGES:
                return norm
    except Exception:
        pass
    return None


def _write_metadata_preferred_language(supabase: Client, user_id: str, lang_code: str) -> None:
    """Persist preferred_language inside auth.users.user_metadata without overwriting other metadata."""
    try:
        admin_res = supabase.auth.admin.get_user_by_id(user_id)
        existing_meta = dict(getattr(getattr(admin_res, "user", None), "user_metadata", None) or {})
        existing_meta["preferred_language"] = lang_code
        supabase.auth.admin.update_user_by_id(user_id, {"user_metadata": existing_meta})
    except Exception:
        pass


def get_user_preferred_language(supabase: Client, user_id: str) -> str:
    """Resolve user's saved preferred_language from profiles column or auth metadata (defaults to en-IN)."""
    try:
        res = (
            supabase.table("profiles")
            .select("preferred_language")
            .eq("id", user_id)
            .limit(1)
            .execute()
        )
        if res.data:
            raw = res.data[0].get("preferred_language")
            if isinstance(raw, str) and raw.strip():
                norm = normalize_translation_language(raw)
                if norm in SUPPORTED_TRANSLATION_LANGUAGES:
                    return norm
    except Exception:
        pass
    meta_lang = _read_metadata_preferred_language(supabase, user_id)
    return meta_lang or "en-IN"


@router.get("/me", response_model=ProfileResponse)
async def get_my_profile(
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ProfileResponse:
    """Return the authenticated user's profile."""
    profile_col_missing = False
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
            profile_col_missing = True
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
    if profile_col_missing or not row.get("preferred_language"):
        row["preferred_language"] = _read_metadata_preferred_language(supabase, current_user.id) or "en-IN"
    else:
        row["preferred_language"] = normalize_translation_language(str(row["preferred_language"]))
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


@router.get("/contacts")
async def list_my_contacts(
    q: str = Query(default="", max_length=120),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[dict]:
    """
    Return deduplicated contacts from all families/groups the user belongs to
    plus recent direct-chat peers. Never exposes email addresses.
    """
    try:
        my_memberships = (
            supabase.table("family_members")
            .select("family_id")
            .eq("user_id", current_user.id)
            .execute()
        ).data or []
        family_ids = [row["family_id"] for row in my_memberships]

        groups_by_id: dict[str, dict] = {}
        groups_by_user: dict[str, list[dict]] = {}
        candidate_ids: set[str] = set()

        if family_ids:
            fams_res = (
                supabase.table("families")
                .select("id, name, kind")
                .in_("id", family_ids)
                .execute()
            ).data or []
            for f in fams_res:
                groups_by_id[f["id"]] = {
                    "id": f["id"],
                    "name": f.get("name") or "Group",
                    "kind": f.get("kind") or "family",
                }

            all_fm = (
                supabase.table("family_members")
                .select("family_id, user_id")
                .in_("family_id", family_ids)
                .execute()
            ).data or []
            for row in all_fm:
                uid = row["user_id"]
                if uid == current_user.id:
                    continue
                candidate_ids.add(uid)
                g_info = groups_by_id.get(row["family_id"])
                if g_info:
                    existing = groups_by_user.setdefault(uid, [])
                    if not any(g["id"] == g_info["id"] for g in existing):
                        existing.append(g_info)

        # Include recent direct-message peers so users can quickly resume or search contacts
        my_parts = (
            supabase.table("conversation_participants")
            .select("conversation_id")
            .eq("user_id", current_user.id)
            .execute()
        ).data or []
        recent_dm_at: dict[str, str] = {}
        if my_parts:
            conv_ids = [p["conversation_id"] for p in my_parts]
            dm_convs = (
                supabase.table("conversations")
                .select("id, updated_at")
                .in_("id", conv_ids)
                .eq("kind", "direct")
                .execute()
            ).data or []
            dm_updated = {c["id"]: c.get("updated_at") or "" for c in dm_convs}
            if dm_updated:
                dm_parts = (
                    supabase.table("conversation_participants")
                    .select("conversation_id, user_id")
                    .in_("conversation_id", list(dm_updated.keys()))
                    .execute()
                ).data or []
                for p in dm_parts:
                    uid = p["user_id"]
                    if uid == current_user.id:
                        continue
                    candidate_ids.add(uid)
                    ts = dm_updated.get(p["conversation_id"], "")
                    if ts > recent_dm_at.get(uid, ""):
                        recent_dm_at[uid] = ts

        if not candidate_ids:
            return []

        profs = (
            supabase.table("profiles")
            .select("id, username, full_name, avatar_url")
            .in_("id", list(candidate_ids))
            .execute()
        ).data or []
    except APIError as exc:
        _raise_for_postgrest_error(exc)

    query = q.strip().lower()
    contacts: list[dict] = []
    for p in profs:
        uid = p["id"]
        full_name = p.get("full_name") or "MyFamily Member"
        username = p.get("username")
        if query:
            hay = f"{full_name} {username or ''} {uid}".lower()
            if query not in hay:
                continue
        contacts.append(
            {
                "id": uid,
                "username": username,
                "full_name": full_name,
                "avatar_url": p.get("avatar_url"),
                "groups": groups_by_user.get(uid, []),
                "last_chatted_at": recent_dm_at.get(uid) or None,
            }
        )

    recent = sorted(
        [c for c in contacts if c["last_chatted_at"]],
        key=lambda c: c["last_chatted_at"] or "",
        reverse=True,
    )
    others = sorted(
        [c for c in contacts if not c["last_chatted_at"]],
        key=lambda c: c["full_name"].lower(),
    )
    return recent + others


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
    requested_pref_lang: str | None = None
    if payload.preferred_language is not None:
        norm_lang = normalize_translation_language(payload.preferred_language)
        if norm_lang not in SUPPORTED_TRANSLATION_LANGUAGES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Unsupported preferred language '{payload.preferred_language}'.",
            )
        requested_pref_lang = norm_lang
        updates["preferred_language"] = norm_lang
        # Always mirror to auth user_metadata so cross-login & cross-device persistence works
        # even if migration 005_profile_preferred_language.sql hasn't been executed yet.
        _write_metadata_preferred_language(supabase, current_user.id, norm_lang)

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

        try:
            result = (
                supabase.table("profiles")
                .update(updates)
                .eq("id", current_user.id)
                .execute()
            )
        except APIError as col_exc:
            if getattr(col_exc, "code", None) in ("42703", "PGRST204") and "preferred_language" in updates:
                fallback_updates = {k: v for k, v in updates.items() if k != "preferred_language"}
                result = (
                    supabase.table("profiles")
                    .update(fallback_updates)
                    .eq("id", current_user.id)
                    .execute()
                )
            else:
                raise
    except APIError as exc:
        _raise_for_postgrest_error(exc)

    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profile not found.",
        )
    row = dict(result.data[0])
    if requested_pref_lang is not None:
        row["preferred_language"] = requested_pref_lang
    elif not row.get("preferred_language"):
        row["preferred_language"] = _read_metadata_preferred_language(supabase, current_user.id) or "en-IN"
    row["is_demo_account"] = is_demo_account_eligible(row, current_user.email)
    return ProfileResponse(**row)
