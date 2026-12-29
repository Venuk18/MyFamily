from datetime import datetime, time as _time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from postgrest.exceptions import APIError
from supabase import Client

from app.routes.activities import _require_family_member
from app.schemas_catchup import (
    BondingInsightsResponse,
    ExperiencePreferencesResponse,
    ProactiveFeedbackRequest,
    ProactiveHomeBriefResponse,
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

    # H2. Cross-Generational Shared Memory / Daily Reflection
    memory_key = f"bonding:memory:{today_str}"
    if memory_key not in skip_keys:
        candidates.append(
            ProactiveSuggestionItem(
                suggestion_key=memory_key,
                trigger_type="generational_memory",
                priority=62,
                experience_type="story",
                title=f"Share a memory across generations in {fam_name}",
                message="How was your day? Would you like to share a favorite memory or experience with your family?",
                rationale="Cross-generational storytelling helps grandparents, parents, and younger members connect.",
                suggested_prompt="Suggest a cross-generational memory prompt we can all answer.",
                is_fictional=False,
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


def build_proactive_home_brief(
    supabase: Client,
    *,
    user_id: str,
    timezone_name: str | None = None,
) -> ProactiveHomeBriefResponse:
    """
    Build a concise, non-repetitive login/home brief for the floating assistant popup,
    respecting opt-in, quiet hours, and pause preferences.
    """
    today_str = datetime.now(timezone.utc).date().isoformat()
    total_unread = 0
    try:
        parts = (
            supabase.table("conversation_participants")
            .select("conversation_id, last_read_at")
            .eq("user_id", user_id)
            .execute()
            .data
            or []
        )
        if parts:
            read_by_conv = {p["conversation_id"]: p.get("last_read_at") or "1970-01-01T00:00:00Z" for p in parts}
            msgs = (
                supabase.table("messages")
                .select("conversation_id, sender_id, created_at")
                .in_("conversation_id", list(read_by_conv.keys()))
                .order("created_at", desc=True)
                .limit(200)
                .execute()
                .data
                or []
            )
            for m in msgs:
                if m.get("sender_id") != user_id and (m.get("created_at") or "") > read_by_conv.get(m.get("conversation_id"), ""):
                    total_unread += 1
    except APIError:
        pass

    mem_rows = (
        supabase.table("family_members")
        .select("family_id")
        .eq("user_id", user_id)
        .limit(5)
        .execute()
        .data
        or []
    )
    if not mem_rows:
        return ProactiveHomeBriefResponse(
            total_unread_messages=total_unread,
            headline="Welcome! Create or join a family group to start connecting.",
            primary_action="assistant",
            dismiss_key=f"home_brief:no_family:{today_str}",
        )

    primary_fid = mem_rows[0]["family_id"]
    fam_res = supabase.table("families").select("id, name").eq("id", primary_fid).limit(1).execute()
    fam_name = fam_res.data[0]["name"] if fam_res.data else "Your Family"

    prefs = get_member_preferences(supabase, user_id=user_id, family_id=primary_fid)
    if not prefs.proactive_enabled or not prefs.notification_opt_in:
        return ProactiveHomeBriefResponse(
            family_id=primary_fid,
            family_name=fam_name,
            total_unread_messages=total_unread,
            headline="Proactive home check-ins are paused.",
            dismiss_key=f"home_brief:disabled:{today_str}",
            suppressed_reason="proactive_disabled",
        )

    now_utc = datetime.now(timezone.utc)
    paused_until = _parse_iso_dt(prefs.proactive_paused_until)
    if paused_until and paused_until > now_utc:
        return ProactiveHomeBriefResponse(
            family_id=primary_fid,
            family_name=fam_name,
            total_unread_messages=total_unread,
            headline="Proactive home check-ins are paused.",
            dismiss_key=f"home_brief:paused:{today_str}",
            suppressed_reason="paused",
        )

    local_now = _now_in_tz(timezone_name or prefs.timezone)
    if _is_within_quiet_hours(local_now, prefs.quiet_hours_start, prefs.quiet_hours_end):
        return ProactiveHomeBriefResponse(
            family_id=primary_fid,
            family_name=fam_name,
            total_unread_messages=total_unread,
            headline="Quiet hours active.",
            dismiss_key=f"home_brief:quiet:{today_str}",
            suppressed_reason="quiet_hours",
        )

    upcoming_title: str | None = None
    upcoming_date: str | None = None
    try:
        acts = (
            supabase.table("family_activities")
            .select("title, activity_date, status")
            .eq("family_id", primary_fid)
            .order("activity_date")
            .limit(10)
            .execute()
            .data
            or []
        )
        upcoming = next(
            (a for a in acts if a.get("status") in ("proposed", "confirmed") and (a.get("activity_date") or "") >= today_str),
            None,
        )
        if upcoming:
            upcoming_title = upcoming.get("title")
            upcoming_date = upcoming.get("activity_date")
    except APIError:
        pass

    proactive_res = evaluate_proactive_suggestion(
        supabase,
        user_id=user_id,
        family_id=primary_fid,
        timezone_name=timezone_name,
        prefs=prefs,
    )

    from app.services.festival_calendar import get_upcoming_festivals
    upcoming_fests = get_upcoming_festivals(
        tz_name=timezone_name or prefs.timezone,
        days_ahead=5,
        language=prefs.preferred_language,
    )
    soonest_fest = upcoming_fests[0] if upcoming_fests else None

    if total_unread > 0:
        headline = f"You have {total_unread} unread message{'s' if total_unread != 1 else ''}. Want me to catch you up?"
        primary_action = "catchup"
        dismiss_key = f"home_brief:unread:{total_unread}:{today_str}"
    elif soonest_fest:
        headline = soonest_fest["greeting"]
        primary_action = "assistant"
        dismiss_key = f"home_brief:{soonest_fest['occasion_key']}:{soonest_fest['days_until']}"
    elif upcoming_title:
        headline = f"Your group has \"{upcoming_title}\" coming up ({upcoming_date})."
        primary_action = "activity"
        dismiss_key = f"home_brief:activity:{upcoming_title}:{today_str}"
    elif proactive_res.suggestion:
        headline = proactive_res.suggestion.message
        primary_action = "game" if proactive_res.suggestion.experience_type == "game" else "assistant"
        dismiss_key = f"home_brief:{proactive_res.suggestion.suggestion_key}"
    else:
        headline = f"You're all caught up with {fam_name}! Want a quick recap or a festival plan?"
        primary_action = "catchup"
        dismiss_key = f"home_brief:welcome:{today_str}"

    return ProactiveHomeBriefResponse(
        family_id=primary_fid,
        family_name=fam_name,
        total_unread_messages=total_unread,
        upcoming_activity_title=upcoming_title,
        upcoming_activity_date=upcoming_date,
        proactive_suggestion=proactive_res.suggestion,
        headline=headline,
        primary_action=primary_action,
        dismiss_key=dismiss_key,
    )


def get_bonding_insights(
    supabase: Client,
    *,
    user_id: str,
    family_id: str,
) -> BondingInsightsResponse:
    """Measure activity participation and suggestion acceptance with user consent."""
    _require_family_member(supabase, family_id, user_id)
    prefs = get_member_preferences(supabase, user_id=user_id, family_id=family_id)
    if not prefs.proactive_enabled:
        return BondingInsightsResponse(
            family_id=family_id,
            consent_enabled=False,
            encouragement_note="Enable proactive experience insights in Preferences to track group bonding progress.",
        )

    activities_joined = 0
    games_played = 0
    stories_contributed = 0
    accepted = 0
    dismissed = 0

    try:
        acts = supabase.table("family_activities").select("id").eq("family_id", family_id).execute().data or []
        act_ids = [a["id"] for a in acts]
        if act_ids:
            parts = (
                supabase.table("family_activity_participants")
                .select("id")
                .eq("user_id", user_id)
                .eq("rsvp_status", "accepted")
                .in_("activity_id", act_ids)
                .execute()
                .data
                or []
            )
            activities_joined = len(parts)
    except APIError:
        pass

    try:
        games = supabase.table("game_sessions").select("id").eq("family_id", family_id).execute().data or []
        games_played = len(games)
    except APIError:
        pass

    try:
        stories = supabase.table("family_stories").select("id").eq("family_id", family_id).execute().data or []
        stories_contributed = len(stories)
    except APIError:
        pass

    try:
        evs = (
            supabase.table("proactive_suggestion_events")
            .select("status")
            .eq("user_id", user_id)
            .eq("family_id", family_id)
            .execute()
            .data
            or []
        )
        accepted = sum(1 for e in evs if e.get("status") == "accepted")
        dismissed = sum(1 for e in evs if e.get("status") == "dismissed")
    except APIError:
        pass

    return BondingInsightsResponse(
        family_id=family_id,
        consent_enabled=True,
        activities_joined=activities_joined,
        games_played=games_played,
        stories_contributed=stories_contributed,
        suggestions_accepted=accepted,
        suggestions_dismissed=dismissed,
        encouragement_note="Keep connecting across generations with shared stories, games, and quick check-ins!",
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
