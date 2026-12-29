import logging
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from postgrest.exceptions import APIError
from pydantic import BaseModel, Field
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.routes.activities import _require_creator_or_admin, _require_family_member
from app.services.assistant.preference_service import get_member_preferences
from app.services.festival_calendar import get_upcoming_festivals, local_today
from app.supabase_client import get_supabase_admin

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1", tags=["occasions-and-polls"])


def _handle_migration_018_error(exc: APIError, feature: str) -> None:
    code = getattr(exc, "code", None)
    message = getattr(exc, "message", str(exc))
    logger.error("Supabase %s error (code=%s): %s", feature, code, message)
    if code in ("PGRST204", "PGRST205", "42P01", "42703"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                f"{feature} tables are not initialized. "
                "Run migration 018_festivals_occasions_and_polls.sql in Supabase SQL Editor."
            ),
        ) from exc
    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"Database query failed: {message}",
    ) from exc


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class FamilyOccasionCreateRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    title: str = Field(min_length=1, max_length=120)
    occasion_type: Literal["birthday", "anniversary", "custom"] = "birthday"
    person_name: str | None = Field(default=None, max_length=100)
    month: int = Field(ge=1, le=12)
    day: int = Field(ge=1, le=31)
    year: int | None = Field(default=None, ge=1900, le=2100)
    reminder_days: list[int] = Field(default_factory=lambda: [7, 1, 0], max_length=5)


class OccasionReminderActionRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    occasion_key: str = Field(min_length=1, max_length=160)
    reminder_offset_days: int = Field(default=0, ge=0, le=365)
    action: Literal["shown", "remind_later", "dismissed", "acted"]
    snooze_hours: int = Field(default=24, ge=1, le=336)


class PollCreateRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    conversation_id: str | None = Field(default=None, max_length=120)
    question: str = Field(min_length=3, max_length=240)
    options: list[str] = Field(min_length=2, max_length=8)
    occasion_key: str | None = Field(default=None, max_length=160)
    confirmed: bool = True


class PollVoteRequest(BaseModel):
    option_id: str = Field(min_length=1, max_length=120)


# ---------------------------------------------------------------------------
# Occasions & Festivals
# ---------------------------------------------------------------------------

def _safe_date(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:
        # Handle Feb 29 on non-leap years as Feb 28
        if month == 2 and day == 29:
            return date(year, 2, 28)
        return None


def _build_user_occasion_greeting(title: str, occ_type: str, days_until: int, language: str | None) -> tuple[str, str]:
    lang = (language or "en-IN").lower()
    when = "today" if days_until == 0 else "tomorrow" if days_until == 1 else f"in {days_until} days"
    if lang.startswith("te"):
        if occ_type == "birthday":
            return (f"{title} {days_until} రోజుల్లో ఉంది 🎂 శుభాకాంక్షలు పంపుదామా?", f"{title} శుభాకాంక్షలు! ఆనందంగా, ఆరోగ్యంగా ఉండాలని కోరుకుంటున్నాను 🎂")
        return (f"{title} త్వరలో ఉంది 🎉 అందరం కలిసి జరుపుకుందామా?", f"{title} శుభాకాంక్షలు! ఎల్లప్పుడూ సంతోషంగా ఉండాలని కోరుకుంటున్నాను 🎉")
    if occ_type == "birthday":
        return (
            f"{title} is {when} 🎂 Want to plan a surprise or send wishes?",
            f"Happy Birthday! Wishing endless joy, health, and laughter on {title} 🎂",
        )
    if occ_type == "anniversary":
        return (
            f"{title} is {when} 💐 Shall we plan dinner or send warm wishes?",
            f"Happy Anniversary! Celebrating the wonderful bond on {title} 💐",
        )
    return (
        f"{title} is {when} 🎉 Ready to plan something together?",
        f"Warm wishes on {title}! 🎉",
    )


def _is_within_quiet_hours_simple(tz_name: str | None, start_str: str | None, end_str: str | None) -> bool:
    if not start_str or not end_str:
        return False
    from app.services.assistant.proactive_suggestions import _is_within_quiet_hours, _now_in_tz

    return _is_within_quiet_hours(_now_in_tz(tz_name), start_str, end_str)


@router.get("/occasions/upcoming")
async def list_upcoming_occasions(
    family_id: str = Query(min_length=1, max_length=120),
    days_ahead: int = Query(default=45, ge=1, le=365),
    timezone_name: str | None = Query(default=None, alias="timezone", max_length=80),
    region: str = Query(default="all", max_length=40),
    language: str | None = Query(default=None, max_length=20),
    reference_date: str | None = Query(default=None, max_length=20),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict:
    """
    Return upcoming maintained festivals + family birthdays/anniversaries with
    deduplicated reminder states respecting timezone, language, opt-out, and quiet hours.
    """
    _require_family_member(supabase, family_id, current_user.id)

    prefs = None
    try:
        prefs = get_member_preferences(supabase, user_id=current_user.id, family_id=family_id)
    except HTTPException:
        pass

    effective_tz = timezone_name or (prefs.timezone if prefs else None)
    effective_lang = language or (prefs.preferred_language if prefs else "en-IN")
    quiet_now = bool(
        prefs
        and _is_within_quiet_hours_simple(effective_tz, prefs.quiet_hours_start, prefs.quiet_hours_end)
    )
    opted_out = bool(prefs and not prefs.notification_opt_in)

    ref_date: date | None = None
    if reference_date:
        try:
            ref_date = date.fromisoformat(reference_date)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="reference_date must be YYYY-MM-DD.",
            ) from exc

    today = ref_date or local_today(effective_tz)

    # 1. Maintained festivals (year-specific dates!)
    items = get_upcoming_festivals(
        tz_name=effective_tz,
        days_ahead=days_ahead,
        region=region,
        language=effective_lang,
        reference_date=today,
    )

    # 2. User-provided birthdays & anniversaries (graceful if migration 018 not run yet)
    try:
        occ_rows = (
            supabase.table("family_occasions")
            .select("*")
            .eq("family_id", family_id)
            .execute()
            .data
            or []
        )
        for row in occ_rows:
            candidate: date | None = None
            for yr in (today.year, today.year + 1):
                d = _safe_date(yr, int(row["month"]), int(row["day"]))
                if d is not None and 0 <= (d - today).days <= days_ahead:
                    candidate = d
                    break
            if candidate is None:
                continue
            diff = (candidate - today).days
            greeting, wish = _build_user_occasion_greeting(
                row["title"], row.get("occasion_type") or "custom", diff, effective_lang
            )
            rem_days = row.get("reminder_days") if isinstance(row.get("reminder_days"), list) else [7, 1, 0]
            occ_type = row.get("occasion_type") or "custom"
            items.append(
                {
                    "occasion_key": f"family_occasion:{row['id']}:{candidate.year}",
                    "occasion_id": row["id"],
                    "slug": occ_type,
                    "title": row["title"],
                    "emoji": "🎂" if occ_type == "birthday" else "💐" if occ_type == "anniversary" else "🎉",
                    "category": occ_type,
                    "region": "family",
                    "date": candidate.isoformat(),
                    "days_until": diff,
                    "is_user_defined": True,
                    "person_name": row.get("person_name"),
                    "accent": "#e11d48" if occ_type == "birthday" else "#c026d3",
                    "greeting": greeting,
                    "wish_text": wish,
                    "reminder_days": rem_days,
                    "suggested_poll": {
                        "question": f"How should we celebrate {row['title']}?",
                        "options": ["Cake & dinner at home", "Restaurant outing", "Surprise video call", "Gift pool together"],
                    },
                    "activity_ideas": [f"Plan a celebration for {row['title']}", "Collect wishes from everyone"],
                }
            )
    except APIError:
        pass

    # 3. Load deduplicated reminder events for this user & family
    dismissed_or_snoozed: dict[tuple[str, int], dict] = {}
    try:
        ev_rows = (
            supabase.table("occasion_reminder_events")
            .select("*")
            .eq("user_id", current_user.id)
            .eq("family_id", family_id)
            .execute()
            .data
            or []
        )
        for ev in ev_rows:
            dismissed_or_snoozed[(ev["occasion_key"], int(ev.get("reminder_offset_days") or 0))] = ev
    except APIError:
        pass

    now_utc = datetime.now(timezone.utc)
    default_offsets = [7, 1, 0]
    enriched: list[dict] = []
    for item in items:
        offsets = item.get("reminder_days") or default_offsets
        diff = int(item["days_until"])
        active_offset = diff if diff in offsets else (0 if diff == 0 else min(offsets, key=lambda o: abs(o - diff)))
        ev = dismissed_or_snoozed.get((item["occasion_key"], active_offset))
        status_label = "ready"
        suppressed_reason: str | None = None
        if ev:
            if ev.get("status") in ("dismissed", "acted"):
                status_label = ev["status"]
                suppressed_reason = ev["status"]
            elif ev.get("status") == "reminded_later" and ev.get("snoozed_until"):
                try:
                    sn_dt = datetime.fromisoformat(str(ev["snoozed_until"]).replace("Z", "+00:00"))
                    if sn_dt.tzinfo is None:
                        sn_dt = sn_dt.replace(tzinfo=timezone.utc)
                    if sn_dt > now_utc:
                        status_label = "snoozed"
                        suppressed_reason = "snoozed"
                except ValueError:
                    pass
        if not suppressed_reason and opted_out:
            suppressed_reason = "opted_out"
        elif not suppressed_reason and quiet_now:
            suppressed_reason = "quiet_hours"

        should_remind = diff <= 7 and suppressed_reason is None
        enriched.append(
            {
                **item,
                "reminder_offset_days": active_offset,
                "reminder_status": status_label,
                "should_remind": should_remind,
                "suppressed_reason": suppressed_reason,
            }
        )

    enriched.sort(key=lambda r: (r["days_until"], r["title"]))
    return {
        "family_id": family_id,
        "today": today.isoformat(),
        "timezone": effective_tz or "UTC",
        "language": effective_lang,
        "quiet_hours_active": quiet_now,
        "opted_out": opted_out,
        "occasions": enriched,
    }


@router.get("/occasions")
async def list_family_occasions(
    family_id: str = Query(min_length=1, max_length=120),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[dict]:
    _require_family_member(supabase, family_id, current_user.id)
    try:
        res = (
            supabase.table("family_occasions")
            .select("*")
            .eq("family_id", family_id)
            .order("month")
            .order("day")
            .execute()
        )
        return res.data or []
    except APIError as exc:
        _handle_migration_018_error(exc, "Occasions")
        return []


@router.post("/occasions", status_code=status.HTTP_201_CREATED)
async def create_family_occasion(
    payload: FamilyOccasionCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict:
    _require_family_member(supabase, payload.family_id, current_user.id)
    if _safe_date(2024, payload.month, payload.day) is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid month/day combination.",
        )
    clean_days = sorted({d for d in payload.reminder_days if 0 <= d <= 60}, reverse=True) or [7, 1, 0]
    try:
        res = (
            supabase.table("family_occasions")
            .insert(
                {
                    "family_id": payload.family_id,
                    "title": payload.title.strip(),
                    "occasion_type": payload.occasion_type,
                    "person_name": payload.person_name.strip() if payload.person_name else None,
                    "month": payload.month,
                    "day": payload.day,
                    "year": payload.year,
                    "reminder_days": clean_days,
                    "created_by": current_user.id,
                }
            )
            .execute()
        )
        return (res.data or [{}])[0]
    except APIError as exc:
        _handle_migration_018_error(exc, "Occasions")
        raise


@router.delete("/occasions/{occasion_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_family_occasion(
    occasion_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> None:
    try:
        res = (
            supabase.table("family_occasions")
            .select("*")
            .eq("id", occasion_id)
            .limit(1)
            .execute()
        )
    except APIError as exc:
        _handle_migration_018_error(exc, "Occasions")
        return
    if not res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Occasion not found.")
    occ = res.data[0]
    membership = _require_family_member(supabase, occ["family_id"], current_user.id)
    _require_creator_or_admin(occ, membership, current_user.id)
    supabase.table("family_occasions").delete().eq("id", occasion_id).execute()


@router.post("/occasions/reminders/action")
async def record_occasion_reminder_action(
    payload: OccasionReminderActionRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict:
    """Persist deduplicated dismiss / remind_later / acted status across devices."""
    _require_family_member(supabase, payload.family_id, current_user.id)
    snoozed_until = (
        (datetime.now(timezone.utc) + timedelta(hours=payload.snooze_hours)).isoformat()
        if payload.action == "remind_later"
        else None
    )
    status_value = "reminded_later" if payload.action == "remind_later" else payload.action
    try:
        existing = (
            supabase.table("occasion_reminder_events")
            .select("id")
            .eq("user_id", current_user.id)
            .eq("family_id", payload.family_id)
            .eq("occasion_key", payload.occasion_key)
            .eq("reminder_offset_days", payload.reminder_offset_days)
            .limit(1)
            .execute()
        )
        if existing.data:
            (
                supabase.table("occasion_reminder_events")
                .update({"status": status_value, "snoozed_until": snoozed_until})
                .eq("id", existing.data[0]["id"])
                .execute()
            )
        else:
            (
                supabase.table("occasion_reminder_events")
                .insert(
                    {
                        "user_id": current_user.id,
                        "family_id": payload.family_id,
                        "occasion_key": payload.occasion_key,
                        "reminder_offset_days": payload.reminder_offset_days,
                        "status": status_value,
                        "snoozed_until": snoozed_until,
                    }
                )
                .execute()
            )
    except APIError as exc:
        _handle_migration_018_error(exc, "Occasion reminders")
        raise

    return {
        "status": status_value,
        "occasion_key": payload.occasion_key,
        "snoozed_until": snoozed_until,
    }


# ---------------------------------------------------------------------------
# Real Interactive Family Polls
# ---------------------------------------------------------------------------

def _hydrate_polls(supabase: Client, poll_rows: list[dict], current_user_id: str) -> list[dict]:
    if not poll_rows:
        return []
    poll_ids = [p["id"] for p in poll_rows]
    opts_rows = (
        supabase.table("family_poll_options")
        .select("*")
        .in_("poll_id", poll_ids)
        .order("sort_order")
        .execute()
        .data
        or []
    )
    votes_rows = (
        supabase.table("family_poll_votes")
        .select("*")
        .in_("poll_id", poll_ids)
        .execute()
        .data
        or []
    )
    voter_ids = list({v["user_id"] for v in votes_rows} | {p["created_by"] for p in poll_rows})
    prof_map: dict[str, str] = {}
    if voter_ids:
        profs = (
            supabase.table("profiles")
            .select("id, full_name")
            .in_("id", voter_ids)
            .execute()
            .data
            or []
        )
        for pr in profs:
            prof_map[pr["id"]] = pr.get("full_name") or "Member"

    opts_by_poll: dict[str, list[dict]] = {}
    for o in opts_rows:
        opts_by_poll.setdefault(o["poll_id"], []).append(o)

    votes_by_poll: dict[str, list[dict]] = {}
    for v in votes_rows:
        votes_by_poll.setdefault(v["poll_id"], []).append(v)

    results: list[dict] = []
    for p in poll_rows:
        pid = p["id"]
        p_opts = opts_by_poll.get(pid, [])
        p_votes = votes_by_poll.get(pid, [])
        total_votes = len(p_votes)
        my_vote = next((v["option_id"] for v in p_votes if v["user_id"] == current_user_id), None)

        option_items: list[dict] = []
        for o in p_opts:
            matching = [v for v in p_votes if v["option_id"] == o["id"]]
            count = len(matching)
            pct = round((count / total_votes) * 100) if total_votes > 0 else 0
            option_items.append(
                {
                    "id": o["id"],
                    "label": o["label"],
                    "vote_count": count,
                    "percentage": pct,
                    "voters": [prof_map.get(v["user_id"], "Member") for v in matching],
                }
            )

        results.append(
            {
                "id": pid,
                "family_id": p["family_id"],
                "conversation_id": p.get("conversation_id"),
                "question": p["question"],
                "occasion_key": p.get("occasion_key"),
                "status": p.get("status") or "active",
                "created_by": p["created_by"],
                "creator_name": prof_map.get(p["created_by"], "Member"),
                "created_at": p.get("created_at"),
                "total_participants": total_votes,
                "my_option_id": my_vote,
                "options": option_items,
            }
        )
    return results


@router.get("/polls")
async def list_family_polls(
    family_id: str = Query(min_length=1, max_length=120),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[dict]:
    _require_family_member(supabase, family_id, current_user.id)
    try:
        rows = (
            supabase.table("family_polls")
            .select("*")
            .eq("family_id", family_id)
            .order("created_at", desc=True)
            .limit(40)
            .execute()
            .data
            or []
        )
        return _hydrate_polls(supabase, rows, current_user.id)
    except APIError as exc:
        _handle_migration_018_error(exc, "Polls")
        return []


@router.post("/polls", status_code=status.HTTP_201_CREATED)
async def create_family_poll(
    payload: PollCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict:
    """Create a real family poll only after explicit user confirmation."""
    _require_family_member(supabase, payload.family_id, current_user.id)
    if not payload.confirmed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit confirmation is required before publishing a poll.",
        )

    cleaned_options: list[str] = []
    seen_lower: set[str] = set()
    for raw in payload.options:
        label = raw.strip()
        if not label:
            continue
        if label.lower() in seen_lower:
            continue
        seen_lower.add(label.lower())
        cleaned_options.append(label[:120])

    if len(cleaned_options) < 2:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide at least two unique poll options.",
        )

    try:
        poll_res = (
            supabase.table("family_polls")
            .insert(
                {
                    "family_id": payload.family_id,
                    "conversation_id": payload.conversation_id,
                    "question": payload.question.strip(),
                    "occasion_key": payload.occasion_key,
                    "status": "active",
                    "created_by": current_user.id,
                }
            )
            .execute()
        )
        poll = poll_res.data[0]
        for idx, label in enumerate(cleaned_options):
            supabase.table("family_poll_options").insert(
                {
                    "poll_id": poll["id"],
                    "label": label,
                    "sort_order": idx,
                }
            ).execute()
        return _hydrate_polls(supabase, [poll], current_user.id)[0]
    except APIError as exc:
        _handle_migration_018_error(exc, "Polls")
        raise


@router.post("/polls/{poll_id}/vote")
async def vote_family_poll(
    poll_id: str,
    payload: PollVoteRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict:
    """Cast or change the authenticated user's single vote on an active family poll."""
    try:
        poll_res = (
            supabase.table("family_polls")
            .select("*")
            .eq("id", poll_id)
            .limit(1)
            .execute()
        )
    except APIError as exc:
        _handle_migration_018_error(exc, "Polls")
        raise

    if not poll_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Poll not found.")
    poll = poll_res.data[0]
    _require_family_member(supabase, poll["family_id"], current_user.id)

    if poll.get("status") != "active":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This poll is closed.",
        )

    opt_res = (
        supabase.table("family_poll_options")
        .select("id")
        .eq("id", payload.option_id)
        .eq("poll_id", poll_id)
        .limit(1)
        .execute()
    )
    if not opt_res.data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected option does not belong to this poll.",
        )

    existing_vote = (
        supabase.table("family_poll_votes")
        .select("id")
        .eq("poll_id", poll_id)
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )
    if existing_vote.data:
        (
            supabase.table("family_poll_votes")
            .update({"option_id": payload.option_id})
            .eq("id", existing_vote.data[0]["id"])
            .execute()
        )
    else:
        (
            supabase.table("family_poll_votes")
            .insert(
                {
                    "poll_id": poll_id,
                    "option_id": payload.option_id,
                    "user_id": current_user.id,
                }
            )
            .execute()
        )

    return _hydrate_polls(supabase, [poll], current_user.id)[0]


@router.post("/polls/{poll_id}/close")
async def close_family_poll(
    poll_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict:
    try:
        poll_res = (
            supabase.table("family_polls")
            .select("*")
            .eq("id", poll_id)
            .limit(1)
            .execute()
        )
    except APIError as exc:
        _handle_migration_018_error(exc, "Polls")
        raise

    if not poll_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Poll not found.")
    poll = poll_res.data[0]
    membership = _require_family_member(supabase, poll["family_id"], current_user.id)
    _require_creator_or_admin(poll, membership, current_user.id)

    upd = (
        supabase.table("family_polls")
        .update({"status": "closed"})
        .eq("id", poll_id)
        .execute()
    )
    updated_poll = (upd.data or [poll])[0]
    return _hydrate_polls(supabase, [updated_poll], current_user.id)[0]
