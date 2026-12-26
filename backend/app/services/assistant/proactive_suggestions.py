from datetime import datetime, time as _time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from postgrest.exceptions import APIError
from supabase import Client

from app.routes.activities import _require_family_member
from app.schemas_catchup import (
    ExperiencePreferencesResponse,
    ProactiveFeedbackRequest,
    ProactiveSuggestionItem,
    ProactiveSuggestionResponse,
)
from app.services.assistant.preference_service import get_member_preferences


def _now_in_tz(tz_name: str | None) -> datetime:
    now_utc = datetime.now(timezone.utc)
    if tz_name and tz_name.strip():
        try:
            return now_utc.astimezone(ZoneInfo(tz_name.strip()))
        except ZoneInfoNotFoundError:
            pass
    return now_utc


def _is_within_quiet_hours(local_now: datetime, start_str: str | None, end_str: str | None) -> bool:
    if not start_str or not end_str:
        return False
    try:
        start_t = _time.fromisoformat(start_str)
        end_t = _time.fromisoformat(end_str)
    except ValueError:
        return False
    curr_t = local_now.time().replace(tzinfo=None)
    if start_t <= end_t:
        return start_t <= curr_t <= end_t
    # Overnight span (e.g. 22:00 to 07:00)
    return curr_t >= start_t or curr_t <= end_t


def _parse_iso_dt(raw: str | None) -> datetime | None:
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


def evaluate_proactive_suggestion(
    supabase: Client,
    *,
    user_id: str,
    family_id: str,
    timezone_name: str | None = None,
    prefs: ExperiencePreferencesResponse | None = None,
) -> ProactiveSuggestionResponse:
    """
    Generate an explainable, non-intrusive proactive suggestion prioritizing Activities first,
    strictly respecting opt-in, quiet hours, cooldowns, snooze windows, and dismissed items.
    """
    _require_family_member(supabase, family_id, user_id)
    prefs = prefs or get_member_preferences(supabase, user_id=user_id, family_id=family_id)

    if not prefs.proactive_enabled:
        return ProactiveSuggestionResponse(family_id=family_id, suppressed_reason="proactive_disabled")

    local_now = _now_in_tz(timezone_name)
    if _is_within_quiet_hours(local_now, prefs.quiet_hours_start, prefs.quiet_hours_end):
        return ProactiveSuggestionResponse(family_id=family_id, suppressed_reason="quiet_hours")

    now_utc = datetime.now(timezone.utc)
    dismissed_keys: set[str] = set()
    try:
        events = (
            supabase.table("proactive_suggestion_events")
            .select("*")
            .eq("user_id", user_id)
            .eq("family_id", family_id)
            .order("created_at", desc=True)
            .limit(20)
            .execute()
            .data
            or []
        )
        for ev in events:
            if ev.get("status") == "dismissed":
                dismissed_keys.add(ev["suggestion_key"])
            if ev.get("status") == "snoozed":
                snoozed_until = _parse_iso_dt(ev.get("snoozed_until"))
                if snoozed_until and snoozed_until > now_utc:
                    return ProactiveSuggestionResponse(family_id=family_id, suppressed_reason="snoozed")
        if events:
            latest_dt = _parse_iso_dt(events[0].get("created_at"))
            if latest_dt and (now_utc - latest_dt) < timedelta(hours=prefs.cooldown_hours):
                return ProactiveSuggestionResponse(family_id=family_id, suppressed_reason="cooldown")
    except APIError:
        pass

    # Gather real group signals
    fam_res = supabase.table("families").select("name, kind").eq("id", family_id).limit(1).execute()
    fam = fam_res.data[0] if fam_res.data else {"name": "Your Group", "kind": "family"}
    fam_name = fam["name"]
    member_rows = supabase.table("family_members").select("user_id").eq("family_id", family_id).execute().data or []
    member_count = len(member_rows)

    today_str = local_now.date().isoformat()
    recent_activities: list[dict] = []
    recent_games: list[dict] = []
    recent_stories: list[dict] = []
    try:
        act_rows = (
            supabase.table("family_activities")
            .select("id, title, status")
            .eq("family_id", family_id)
            .limit(10)
            .execute()
            .data
            or []
        )
        recent_activities = [a for a in act_rows if a.get("status") != "cancelled"]
    except APIError:
        pass
    try:
        recent_games = (
            supabase.table("game_sessions")
            .select("id, title, status")
            .eq("family_id", family_id)
            .limit(5)
            .execute()
            .data
            or []
        )
    except APIError:
        pass
    try:
        recent_stories = (
            supabase.table("family_stories")
            .select("id, title, status")
            .eq("family_id", family_id)
            .eq("status", "active")
            .limit(3)
            .execute()
            .data
            or []
        )
    except APIError:
        pass

    interest_hint = prefs.interests[0] if prefs.interests else (prefs.preferred_categories[0] if prefs.preferred_categories else "bonding")

    candidates: list[ProactiveSuggestionItem] = []

    # 1. Activity Recommendation (Prioritized first per Phase 4D)
    act_key = f"activity:{interest_hint}:{today_str}"
    if act_key not in dismissed_keys:
        if not recent_activities:
            candidates.append(
                ProactiveSuggestionItem(
                    suggestion_key=act_key,
                    experience_type="activity",
                    title=f"Plan a {prefs.preferred_duration_minutes}-minute {interest_hint} activity",
                    message=f"How about a small {prefs.preferred_duration_minutes}-minute {interest_hint} activity everyone in {fam_name} can join?",
                    rationale=(
                        f"Prioritized for {fam_name} ({member_count} members) because no upcoming activities "
                        f"are scheduled and you prefer {prefs.preferred_duration_minutes}-minute {prefs.participation_mode} experiences."
                    ),
                    suggested_prompt=f"Suggest a {prefs.preferred_duration_minutes}-minute {interest_hint} activity for {member_count} people ({prefs.participation_mode}).",
                )
            )

    # 2. Multiplayer Game Recommendation
    game_key = f"game:who_knows_best:{today_str}"
    if game_key not in dismissed_keys and len(recent_games) == 0:
        candidates.append(
            ProactiveSuggestionItem(
                suggestion_key=game_key,
                experience_type="game",
                title="Play Who Knows the Group Best?",
                message=f"You haven't played a game together recently in {fam_name}. Shall I organize a quick round?",
                rationale=f"No recent multiplayer games found for {fam_name} ({member_count} members).",
                suggested_prompt="Create a quick Who Knows the Group Best game for us.",
            )
        )

    # 3. Collaborative Storytelling (explicitly fictional)
    story_key = f"story:collab:{today_str}"
    if story_key not in dismissed_keys:
        if recent_stories:
            st = recent_stories[0]
            candidates.append(
                ProactiveSuggestionItem(
                    suggestion_key=story_key,
                    experience_type="story",
                    title=f"Continue \"{st['title']}\"",
                    message=f"Want to add the next fictional chapter to \"{st['title']}\" tonight?",
                    rationale=f"Your group has an active collaborative story (\"{st['title']}\").",
                    suggested_prompt=f"Continue our story \"{st['title']}\".",
                    is_fictional=True,
                )
            )
        else:
            candidates.append(
                ProactiveSuggestionItem(
                    suggestion_key=story_key,
                    experience_type="story",
                    title="Start a collaborative story tonight",
                    message=f"Let's create a fun fictional story together for {fam_name}!",
                    rationale="Fictional collaborative storytelling works well asynchronously for all ages.",
                    suggested_prompt="Tell us a fun collaborative story for our group.",
                    is_fictional=True,
                )
            )

    # 4. Catch-Up fallback
    catchup_key = f"catchup:weekly:{today_str}"
    if catchup_key not in dismissed_keys:
        candidates.append(
            ProactiveSuggestionItem(
                suggestion_key=catchup_key,
                experience_type="catchup",
                title="Quick group catch-up",
                message=f"Want a quick catch-up on recent plans and updates in {fam_name}?",
                rationale="Helps members stay aligned on recent decisions and open questions.",
                suggested_prompt="What are our latest family plans?",
            )
        )

    chosen = candidates[0] if candidates else None
    return ProactiveSuggestionResponse(
        family_id=family_id,
        suggestion=chosen,
        suppressed_reason=None if chosen else "all_dismissed",
    )


def record_suggestion_feedback(
    supabase: Client,
    *,
    user_id: str,
    payload: ProactiveFeedbackRequest,
) -> dict[str, str]:
    """Persist user feedback (accepted, dismissed, snoozed) for a proactive suggestion."""
    _require_family_member(supabase, payload.family_id, user_id)
    now_utc = datetime.now(timezone.utc)
    snoozed_until = (
        (now_utc + timedelta(hours=payload.snooze_hours)).isoformat()
        if payload.action == "snoozed"
        else None
    )
    record = {
        "user_id": user_id,
        "family_id": payload.family_id,
        "suggestion_key": payload.suggestion_key,
        "experience_type": payload.experience_type,
        "title": payload.title,
        "rationale": payload.rationale,
        "status": payload.action,
        "snoozed_until": snoozed_until,
        "created_at": now_utc.isoformat(),
    }
    try:
        existing = (
            supabase.table("proactive_suggestion_events")
            .select("id")
            .eq("user_id", user_id)
            .eq("family_id", payload.family_id)
            .eq("suggestion_key", payload.suggestion_key)
            .limit(1)
            .execute()
        )
        if existing.data:
            (
                supabase.table("proactive_suggestion_events")
                .update(record)
                .eq("user_id", user_id)
                .eq("family_id", payload.family_id)
                .eq("suggestion_key", payload.suggestion_key)
                .execute()
            )
        else:
            supabase.table("proactive_suggestion_events").insert(record).execute()
    except APIError:
        pass
    return {"status": payload.action, "suggestion_key": payload.suggestion_key}
