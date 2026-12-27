from datetime import time as _time

from fastapi import HTTPException, status
from postgrest.exceptions import APIError
from supabase import Client

from app.routes.activities import _require_family_member
from app.schemas_catchup import (
    ExperiencePreferencesResponse,
    ExperiencePreferencesUpdateRequest,
)


def _validate_hhmm(val: str | None) -> str | None:
    if val is None or not val.strip():
        return None
    cleaned = val.strip()
    try:
        parsed = _time.fromisoformat(cleaned)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Quiet hours must be in HH:MM format.",
        ) from exc
    return f"{parsed.hour:02d}:{parsed.minute:02d}"


def _clean_str_list(items: list[str] | None, limit: int = 20) -> list[str]:
    if not items:
        return []
    seen: set[str] = set()
    cleaned: list[str] = []
    for item in items:
        val = item.strip()[:60]
        if val and val.lower() not in seen:
            seen.add(val.lower())
            cleaned.append(val)
        if len(cleaned) >= limit:
            break
    return cleaned


def _row_to_response(
    user_id: str,
    family_id: str,
    row: dict | None,
    preferred_language: str,
) -> ExperiencePreferencesResponse:
    if not row:
        return ExperiencePreferencesResponse(
            user_id=user_id,
            family_id=family_id,
            preferred_language=preferred_language or "en-IN",
        )
    return ExperiencePreferencesResponse(
        user_id=user_id,
        family_id=family_id,
        preferred_language=preferred_language or "en-IN",
        interests=list(row.get("interests") or []),
        favorite_games=list(row.get("favorite_games") or []),
        favorite_activities=list(row.get("favorite_activities") or []),
        preferred_categories=list(row.get("preferred_categories") or []),
        communication_style=row.get("communication_style") or "warm",
        storytelling_preferences=list(row.get("storytelling_preferences") or []),
        preferred_duration_minutes=int(row.get("preferred_duration_minutes") or 20),
        participation_mode=row.get("participation_mode") or "hybrid",
        proactive_enabled=bool(row.get("proactive_enabled", False)),
        suggestion_frequency=row.get("suggestion_frequency") or "balanced",
        quiet_hours_start=row.get("quiet_hours_start"),
        quiet_hours_end=row.get("quiet_hours_end"),
        notification_opt_in=bool(row.get("notification_opt_in", True)),
        cooldown_hours=int(row.get("cooldown_hours") or 24),
        timezone=row.get("timezone") or "UTC",
        proactive_paused_until=row.get("proactive_paused_until"),
        max_daily_proactive=int(row.get("max_daily_proactive") or 1),
        max_weekly_proactive=int(row.get("max_weekly_proactive") or 4),
    )


def get_member_preferences(
    supabase: Client,
    *,
    user_id: str,
    family_id: str,
) -> ExperiencePreferencesResponse:
    """Fetch explicit experience preferences for an authorized family member."""
    _require_family_member(supabase, family_id, user_id)
    preferred_lang = "en-IN"
    try:
        prof = (
            supabase.table("profiles")
            .select("preferred_language")
            .eq("id", user_id)
            .limit(1)
            .execute()
        )
        if prof.data:
            preferred_lang = prof.data[0].get("preferred_language") or "en-IN"
    except APIError:
        pass

    try:
        res = (
            supabase.table("member_experience_preferences")
            .select("*")
            .eq("user_id", user_id)
            .eq("family_id", family_id)
            .limit(1)
            .execute()
        )
        row = res.data[0] if res.data else None
        return _row_to_response(user_id, family_id, row, preferred_lang)
    except APIError:
        return _row_to_response(user_id, family_id, None, preferred_lang)


def upsert_member_preferences(
    supabase: Client,
    *,
    user_id: str,
    payload: ExperiencePreferencesUpdateRequest,
) -> ExperiencePreferencesResponse:
    """Persist editable experience preferences for an authorized family member."""
    _require_family_member(supabase, payload.family_id, user_id)
    current = get_member_preferences(supabase, user_id=user_id, family_id=payload.family_id)

    preferred_lang = payload.preferred_language.strip() if payload.preferred_language else current.preferred_language
    if payload.preferred_language:
        try:
            supabase.table("profiles").update({"preferred_language": preferred_lang}).eq("id", user_id).execute()
        except APIError:
            pass

    q_start = (
        _validate_hhmm(payload.quiet_hours_start)
        if payload.quiet_hours_start is not None
        else current.quiet_hours_start
    )
    q_end = (
        _validate_hhmm(payload.quiet_hours_end)
        if payload.quiet_hours_end is not None
        else current.quiet_hours_end
    )

    record = {
        "user_id": user_id,
        "family_id": payload.family_id,
        "interests": _clean_str_list(payload.interests) if payload.interests is not None else current.interests,
        "favorite_games": _clean_str_list(payload.favorite_games) if payload.favorite_games is not None else current.favorite_games,
        "favorite_activities": _clean_str_list(payload.favorite_activities) if payload.favorite_activities is not None else current.favorite_activities,
        "preferred_categories": _clean_str_list(payload.preferred_categories, 15) if payload.preferred_categories is not None else current.preferred_categories,
        "communication_style": payload.communication_style or current.communication_style,
        "storytelling_preferences": _clean_str_list(payload.storytelling_preferences, 15) if payload.storytelling_preferences is not None else current.storytelling_preferences,
        "preferred_duration_minutes": payload.preferred_duration_minutes or current.preferred_duration_minutes,
        "participation_mode": payload.participation_mode or current.participation_mode,
        "proactive_enabled": payload.proactive_enabled if payload.proactive_enabled is not None else current.proactive_enabled,
        "suggestion_frequency": payload.suggestion_frequency or current.suggestion_frequency,
        "quiet_hours_start": q_start,
        "quiet_hours_end": q_end,
        "notification_opt_in": payload.notification_opt_in if payload.notification_opt_in is not None else current.notification_opt_in,
        "cooldown_hours": payload.cooldown_hours or current.cooldown_hours,
        "timezone": (payload.timezone.strip()[:80] if payload.timezone else current.timezone),
        "proactive_paused_until": (
            payload.proactive_paused_until
            if payload.proactive_paused_until is not None
            else current.proactive_paused_until
        ),
        "max_daily_proactive": payload.max_daily_proactive or current.max_daily_proactive,
        "max_weekly_proactive": payload.max_weekly_proactive or current.max_weekly_proactive,
    }

    try:
        existing = (
            supabase.table("member_experience_preferences")
            .select("id")
            .eq("user_id", user_id)
            .eq("family_id", payload.family_id)
            .limit(1)
            .execute()
        )
        if existing.data:
            res = (
                supabase.table("member_experience_preferences")
                .update(record)
                .eq("user_id", user_id)
                .eq("family_id", payload.family_id)
                .execute()
            )
        else:
            res = supabase.table("member_experience_preferences").insert(record).execute()
        saved = res.data[0] if res.data else record
        return _row_to_response(user_id, payload.family_id, saved, preferred_lang)
    except APIError as exc:
        msg = str(exc)
        if "PGRST204" in msg or "42703" in msg:
            for col in ("timezone", "proactive_paused_until", "max_daily_proactive", "max_weekly_proactive"):
                record.pop(col, None)
            if existing.data:
                res = (
                    supabase.table("member_experience_preferences")
                    .update(record)
                    .eq("user_id", user_id)
                    .eq("family_id", payload.family_id)
                    .execute()
                )
            else:
                res = supabase.table("member_experience_preferences").insert(record).execute()
            saved = res.data[0] if res.data else record
            return _row_to_response(user_id, payload.family_id, saved, preferred_lang)
        if "member_experience_preferences" in msg or "PGRST205" in msg or "42P01" in msg:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Preference tables are not initialized. Apply migration 011_preferences_and_proactive_intelligence.sql.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save preferences.",
        ) from exc


def format_preferences_context(prefs: ExperiencePreferencesResponse | None) -> str:
    """Serialize explicit preferences into a concise, non-sensitive prompt context."""
    if prefs is None:
        return ""
    parts = [
        f"style={prefs.communication_style}",
        f"language={prefs.preferred_language}",
        f"preferred_duration={prefs.preferred_duration_minutes}m",
        f"mode={prefs.participation_mode}",
    ]
    if prefs.interests:
        parts.append("interests=" + ", ".join(prefs.interests))
    if prefs.favorite_games:
        parts.append("favorite_games=" + ", ".join(prefs.favorite_games))
    if prefs.favorite_activities:
        parts.append("favorite_activities=" + ", ".join(prefs.favorite_activities))
    if prefs.preferred_categories:
        parts.append("preferred_categories=" + ", ".join(prefs.preferred_categories))
    if prefs.storytelling_preferences:
        parts.append("story_preferences=" + ", ".join(prefs.storytelling_preferences))
    return "; ".join(parts)
