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

    if not prefs.proactive_enabled or not prefs.notification_opt_in:
        return ProactiveSuggestionResponse(family_id=family_id, suppressed_reason="proactive_disabled")

    now_utc = datetime.now(timezone.utc)
    paused_until = _parse_iso_dt(prefs.proactive_paused_until)
    if paused_until and paused_until > now_utc:
        return ProactiveSuggestionResponse(family_id=family_id, suppressed_reason="paused")

    local_now = _now_in_tz(timezone_name or prefs.timezone)
    if _is_within_quiet_hours(local_now, prefs.quiet_hours_start, prefs.quiet_hours_end):
        return ProactiveSuggestionResponse(family_id=family_id, suppressed_reason="quiet_hours")

    dismissed_keys: set[str] = set()
    delivered_keys: set[str] = set()
    disliked_types: set[str] = set()
    preferred_types: set[str] = set()
    daily_count = 0
    weekly_count = 0
    try:
        events = (
            supabase.table("proactive_suggestion_events")
            .select("*")
            .eq("user_id", user_id)
            .eq("family_id", family_id)
            .order("created_at", desc=True)
            .limit(40)
            .execute()
            .data
            or []
        )
        for ev in events:
            st = ev.get("status")
            exp_t = ev.get("experience_type") or ""
            rating = ev.get("feedback_rating")
            if st == "dismissed":
                dismissed_keys.add(ev["suggestion_key"])
            if st in ("delivered", "accepted", "shown"):
                delivered_keys.add(ev["suggestion_key"])
            if rating == "not_useful":
                disliked_types.add(exp_t)
            elif rating == "useful" or st == "accepted":
                preferred_types.add(exp_t)
            if st == "snoozed":
                snoozed_until = _parse_iso_dt(ev.get("snoozed_until"))
                if snoozed_until and snoozed_until > now_utc:
                    return ProactiveSuggestionResponse(family_id=family_id, suppressed_reason="snoozed")
            ev_dt = _parse_iso_dt(ev.get("delivered_at") or ev.get("created_at"))
            if ev_dt and st in ("delivered", "shown", "accepted"):
                age = now_utc - ev_dt
                if age < timedelta(hours=24):
                    daily_count += 1
                if age < timedelta(days=7):
                    weekly_count += 1

        if daily_count >= prefs.max_daily_proactive:
            return ProactiveSuggestionResponse(family_id=family_id, suppressed_reason="daily_limit")
        if weekly_count >= prefs.max_weekly_proactive:
            return ProactiveSuggestionResponse(family_id=family_id, suppressed_reason="weekly_limit")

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
    fam_kind = fam.get("kind") or "family"
    member_rows = supabase.table("family_members").select("user_id").eq("family_id", family_id).execute().data or []
    member_count = len(member_rows)

    today_str = local_now.date().isoformat()
    recent_activities: list[dict] = []
    recent_games: list[dict] = []
    recent_stories: list[dict] = []
    recent_messages: list[dict] = []
    unread_count = 0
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
            .select("id, title, status, created_at")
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
    try:
        convs = (
            supabase.table("conversations")
            .select("id, last_message_at")
            .eq("family_id", family_id)
            .limit(5)
            .execute()
            .data
            or []
        )
        conv_ids = [c["id"] for c in convs]
        if conv_ids:
            recent_messages = (
                supabase.table("messages")
                .select("id, created_at")
                .in_("conversation_id", conv_ids)
                .order("created_at", desc=True)
                .limit(10)
                .execute()
                .data
                or []
            )
            part_rows = (
                supabase.table("conversation_participants")
                .select("conversation_id, last_read_at")
                .eq("user_id", user_id)
                .in_("conversation_id", conv_ids)
                .execute()
                .data
                or []
            )
            latest_read = max((_parse_iso_dt(p.get("last_read_at")) for p in part_rows if p.get("last_read_at")), default=None)
            if latest_read:
                unread_count = sum(
                    1 for m in recent_messages
                    if (_parse_iso_dt(m.get("created_at")) or now_utc) > latest_read
                )
    except APIError:
        pass

    interest_hint = prefs.interests[0] if prefs.interests else (prefs.preferred_categories[0] if prefs.preferred_categories else "bonding")
    skip_keys = dismissed_keys | delivered_keys
    candidates: list[ProactiveSuggestionItem] = []

    # A. Activity Opportunity Trigger (unfinished proposed activities / active stories)
    proposed_acts = [a for a in recent_activities if a.get("status") == "proposed"]
    if proposed_acts:
        act = proposed_acts[0]
        act_opp_key = f"activity_opp:{act['id']}:{today_str}"
        if act_opp_key not in skip_keys:
            candidates.append(
                ProactiveSuggestionItem(
                    suggestion_key=act_opp_key,
                    trigger_type="activity_opportunity",
                    priority=90,
                    experience_type="activity",
                    title=f"Vote or join \"{act['title']}\"",
                    message=f"\"{act['title']}\" is still open in {fam_name}. Want me to rally everyone or open a quick vote?",
                    rationale=f"There is an active proposed activity in {fam_name}.",
                    suggested_prompt=f"Help us finalize {act['title']}.",
                )
            )

    # B. Unread Engagement Trigger
    if unread_count >= 3:
        unread_key = f"unread:{today_str}"
        if unread_key not in skip_keys:
            candidates.append(
                ProactiveSuggestionItem(
                    suggestion_key=unread_key,
                    trigger_type="unread_engagement",
                    priority=85,
                    experience_type="catchup",
                    title=f"Catch up on {unread_count} unread messages",
                    message=f"You have {unread_count} unread messages in {fam_name}. Want a quick summary of decisions and plans?",
                    rationale="Unread group messages detected since your last read timestamp.",
                    suggested_prompt="Catch me up on recent chats.",
                )
            )

    # C. Inactivity Trigger (no messages in last 3 days)
    latest_msg_dt = _parse_iso_dt(recent_messages[0].get("created_at")) if recent_messages else None
    is_inactive = latest_msg_dt is None or (now_utc - latest_msg_dt) >= timedelta(days=3)
    if is_inactive:
        inact_key = f"inactivity:{today_str}"
        if inact_key not in skip_keys:
            candidates.append(
                ProactiveSuggestionItem(
                    suggestion_key=inact_key,
                    trigger_type="inactivity",
                    priority=80,
                    experience_type="game",
                    title=f"Reconnect with {fam_name}",
                    message=f"How about a 5-minute family memory round? Each person shares a favorite childhood moment and guesses whose memory comes next. Want me to set up a game for {fam_name}?",
                    rationale=f"No recent messages in {fam_name} for 3+ days.",
                    suggested_prompt="Create a quick 5-minute icebreaker game for us.",
                )
            )

    # D. Weekly Engagement Trigger (Fri/Sat/Sun)
    if local_now.weekday() in (4, 5, 6):
        weekend_key = f"weekly_weekend:{today_str}"
        if weekend_key not in skip_keys:
            candidates.append(
                ProactiveSuggestionItem(
                    suggestion_key=weekend_key,
                    trigger_type="weekly_engagement",
                    priority=78,
                    experience_type="activity",
                    title=f"Weekend plan for {fam_name}",
                    message=f"It's the weekend! Should we plan a {prefs.preferred_duration_minutes}-minute {interest_hint} hangout for {fam_name}?",
                    rationale=f"Weekend engagement window matched for {fam_kind} group ({member_count} members).",
                    suggested_prompt=f"Suggest a weekend {interest_hint} activity for {member_count} people.",
                )
            )

    # E. Conversation Opportunity Trigger (recent chat without activities/games)
    if recent_messages and not recent_activities and not recent_games:
        conv_key = f"conv_opp:{today_str}"
        if conv_key not in skip_keys:
            candidates.append(
                ProactiveSuggestionItem(
                    suggestion_key=conv_key,
                    trigger_type="conversation_opportunity",
                    priority=75,
                    experience_type="activity",
                    title=f"Turn recent {fam_name} chat into a plan",
                    message=f"Your family has been chatting in {fam_name}. Pick one idea from the conversation and let everyone share a suggestion. Want me to help turn it into an activity?",
                    rationale="Recent group conversation detected with no scheduled activity or game yet.",
                    suggested_prompt="Suggest an activity based on our recent chats.",
                )
            )

    # F. Personal Interest & Activity Recommendation
    act_key = f"activity:{interest_hint}:{today_str}"
    if act_key not in skip_keys and not recent_activities:
        candidates.append(
            ProactiveSuggestionItem(
                suggestion_key=act_key,
                trigger_type="personal_interest",
                priority=86,
                experience_type="activity",
                title=f"Plan a {prefs.preferred_duration_minutes}-minute {interest_hint} activity",
                message=f"How about a {prefs.preferred_duration_minutes}-minute {interest_hint} activity everyone in {fam_name} can join?",
                rationale=(
                    f"Personalized for {fam_name} ({member_count} members) using your {interest_hint} interest "
                    f"and {prefs.participation_mode} preference."
                ),
                suggested_prompt=f"Suggest a {prefs.preferred_duration_minutes}-minute {interest_hint} activity for {member_count} people ({prefs.participation_mode}).",
            )
        )

    # G. AI Surprise / Multiplayer Game Recommendation
    game_key = f"game:surprise:{today_str}"
    if game_key not in skip_keys and len(recent_games) == 0:
        candidates.append(
            ProactiveSuggestionItem(
                suggestion_key=game_key,
                trigger_type="ai_surprise",
                priority=68,
                experience_type="game",
                title="Play Who Knows the Group Best?",
                message=f"I have a fresh game idea for {fam_name}! Want to try a quick round together?",
                rationale=f"No recent multiplayer games found for {fam_name} ({member_count} members).",
                suggested_prompt="Create a quick Who Knows the Group Best game for us.",
            )
        )

    # H. Collaborative Storytelling (explicitly fictional)
    story_key = f"story:collab:{today_str}"
    if story_key not in skip_keys:
        if recent_stories:
            st = recent_stories[0]
            candidates.append(
                ProactiveSuggestionItem(
                    suggestion_key=story_key,
                    trigger_type="activity_opportunity",
                    priority=64,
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
                    trigger_type="ai_surprise",
                    priority=55,
                    experience_type="story",
                    title="Start a collaborative story tonight",
                    message=f"Let's create a fun fictional story together for {fam_name}!",
                    rationale="Fictional collaborative storytelling works well asynchronously for all ages.",
                    suggested_prompt="Tell us a fun collaborative story for our group.",
                    is_fictional=True,
                )
            )

    # I. Catch-Up fallback
    catchup_key = f"catchup:weekly:{today_str}"
    if catchup_key not in skip_keys:
        candidates.append(
            ProactiveSuggestionItem(
                suggestion_key=catchup_key,
                trigger_type="inactivity",
                priority=45,
                experience_type="catchup",
                title="Quick group catch-up",
                message=f"Want a quick catch-up on recent plans and updates in {fam_name}?",
                rationale="Helps members stay aligned on recent decisions and open questions.",
                suggested_prompt="What are our latest family plans?",
            )
        )

    def _score(item: ProactiveSuggestionItem) -> int:
        bonus = 15 if item.experience_type in preferred_types else 0
        penalty = -25 if item.experience_type in disliked_types else 0
        return item.priority + bonus + penalty

    candidates.sort(key=_score, reverse=True)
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
    """Persist user feedback (accepted, dismissed, snoozed, useful/not_useful) for a proactive suggestion."""
    _require_family_member(supabase, payload.family_id, user_id)
    now_utc = datetime.now(timezone.utc)
    snoozed_until = (
        (now_utc + timedelta(hours=payload.snooze_hours)).isoformat()
        if payload.action == "snoozed"
        else None
    )
    record: dict[str, object] = {
        "user_id": user_id,
        "family_id": payload.family_id,
        "suggestion_key": payload.suggestion_key,
        "experience_type": payload.experience_type,
        "trigger_type": payload.trigger_type,
        "title": payload.title,
        "rationale": payload.rationale,
        "status": payload.action,
        "feedback_rating": payload.feedback_rating,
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
        try:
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
        except APIError as col_exc:
            if "PGRST204" in str(col_exc) or "42703" in str(col_exc):
                for c in ("trigger_type", "feedback_rating"):
                    record.pop(c, None)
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
            else:
                raise
    except APIError:
        pass
    return {"status": payload.action, "suggestion_key": payload.suggestion_key}
