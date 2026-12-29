import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from postgrest.exceptions import APIError
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.schemas_activities import (
    ActivityContributionCreateRequest,
    ActivityContributionResponse,
    ActivityCreateRequest,
    ActivityParticipantResponse,
    ActivityPollCreateRequest,
    ActivityPollResponse,
    ActivityPollVoteRequest,
    ActivityResponse,
    ActivityUpdateRequest,
    InviteParticipantsRequest,
    RelatedTaskSummary,
    RsvpUpdateRequest,
)
from app.supabase_client import get_supabase_admin

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/activities", tags=["activities"])


def _handle_activity_db_error(exc: APIError) -> None:
    code = getattr(exc, "code", None)
    message = getattr(exc, "message", str(exc))
    logger.error("Supabase activities error (code=%s): %s", code, message)
    if code in ("PGRST204", "PGRST205", "42P01", "42703"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Activities tables are not initialized. Run migration 006_family_activities.sql in Supabase SQL Editor.",
        ) from exc
    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"Database query failed: {message}",
    ) from exc


def _require_family_member(supabase: Client, family_id: str, user_id: str) -> dict:
    res = (
        supabase.table("family_members")
        .select("role")
        .eq("family_id", family_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this family's activities.",
        )
    return res.data[0]


def _hydrate_activities(supabase: Client, activity_rows: list[dict]) -> list[ActivityResponse]:
    if not activity_rows:
        return []

    act_ids = [row["id"] for row in activity_rows]
    parts_res = (
        supabase.table("family_activity_participants")
        .select("activity_id, user_id, rsvp_status, responded_at")
        .in_("activity_id", act_ids)
        .execute()
    )
    part_rows = parts_res.data or []
    user_ids = list({p["user_id"] for p in part_rows})
    profiles_by_id: dict[str, dict] = {}
    if user_ids:
        prof_res = (
            supabase.table("profiles")
            .select("id, full_name, username, avatar_url")
            .in_("id", user_ids)
            .execute()
        )
        profiles_by_id = {p["id"]: p for p in (prof_res.data or [])}

    parts_by_act: dict[str, list[ActivityParticipantResponse]] = {}
    for p in part_rows:
        prof = profiles_by_id.get(p["user_id"], {})
        parts_by_act.setdefault(p["activity_id"], []).append(
            ActivityParticipantResponse(
                user_id=p["user_id"],
                full_name=prof.get("full_name") or "Family Member",
                username=prof.get("username"),
                avatar_url=prof.get("avatar_url"),
                rsvp_status=p["rsvp_status"],
                responded_at=p.get("responded_at"),
            )
        )

    tasks_by_act: dict[str, list[RelatedTaskSummary]] = {}
    try:
        tasks_res = (
            supabase.table("family_tasks")
            .select("id, activity_id, title, status, priority, due_date")
            .in_("activity_id", act_ids)
            .execute()
        )
        for t in tasks_res.data or []:
            aid = t.get("activity_id")
            if aid:
                tasks_by_act.setdefault(aid, []).append(
                    RelatedTaskSummary(
                        id=t["id"],
                        title=t["title"],
                        status=t.get("status") or "pending",
                        priority=t.get("priority") or "medium",
                        due_date=str(t["due_date"]) if t.get("due_date") else None,
                    )
                )
    except APIError:
        pass

    return [
        ActivityResponse(
            id=row["id"],
            family_id=row["family_id"],
            title=row["title"],
            description=row.get("description") or "",
            category=row.get("category") or "general",
            activity_date=str(row["activity_date"]),
            start_time=row.get("start_time"),
            end_time=row.get("end_time"),
            location=row.get("location"),
            status=row.get("status") or "proposed",
            participation_policy=row.get("participation_policy") or "open",
            created_by=row["created_by"],
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
            participants=parts_by_act.get(row["id"], []),
            related_tasks=tasks_by_act.get(row["id"], []),
        )
        for row in activity_rows
    ]


def _load_activity_and_require_member(
    supabase: Client, activity_id: str, user_id: str
) -> tuple[dict, dict]:
    try:
        act_res = (
            supabase.table("family_activities")
            .select("*")
            .eq("id", activity_id)
            .limit(1)
            .execute()
        )
    except APIError as exc:
        _handle_activity_db_error(exc)

    if not act_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activity not found.")
    activity = act_res.data[0]
    membership = _require_family_member(supabase, activity["family_id"], user_id)
    return activity, membership


def _require_creator_or_admin(activity: dict, membership: dict, user_id: str) -> None:
    if activity["created_by"] != user_id and membership.get("role") not in ("owner", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the activity creator or a family admin/owner can modify this activity.",
        )


@router.get("", response_model=list[ActivityResponse])
async def list_family_activities(
    family_id: str = Query(min_length=1, max_length=120),
    limit: int = Query(default=50, ge=1, le=200),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[ActivityResponse]:
    """List activities for an authorized family."""
    _require_family_member(supabase, family_id, current_user.id)
    try:
        res = (
            supabase.table("family_activities")
            .select("*")
            .eq("family_id", family_id)
            .order("activity_date")
            .limit(limit)
            .execute()
        )
        return _hydrate_activities(supabase, res.data or [])
    except APIError as exc:
        _handle_activity_db_error(exc)


@router.post("", response_model=ActivityResponse, status_code=status.HTTP_201_CREATED)
async def create_family_activity(
    payload: ActivityCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ActivityResponse:
    """Create a family activity and invite eligible family members."""
    _require_family_member(supabase, payload.family_id, current_user.id)

    title = payload.title.strip()
    if not title:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Activity title cannot be empty.",
        )

    try:
        if payload.idempotency_key:
            existing = (
                supabase.table("family_activities")
                .select("*")
                .eq("family_id", payload.family_id)
                .eq("idempotency_key", payload.idempotency_key)
                .limit(1)
                .execute()
            )
            if existing.data:
                return _hydrate_activities(supabase, existing.data)[0]

        # Validate all invited participants belong to this family
        unique_participant_ids = list(dict.fromkeys([current_user.id, *payload.participant_ids]))
        fam_members_res = (
            supabase.table("family_members")
            .select("user_id")
            .eq("family_id", payload.family_id)
            .in_("user_id", unique_participant_ids)
            .execute()
        )
        eligible_ids = {r["user_id"] for r in (fam_members_res.data or [])}
        ineligible = [uid for uid in unique_participant_ids if uid not in eligible_ids]
        if ineligible:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="All invited participants must be members of this family.",
            )

        insert_data: dict[str, object] = {
            "family_id": payload.family_id,
            "title": title,
            "description": payload.description.strip(),
            "category": payload.category,
            "activity_date": payload.activity_date,
            "start_time": payload.start_time,
            "end_time": payload.end_time,
            "location": payload.location.strip() if payload.location and payload.location.strip() else None,
            "status": payload.status,
            "participation_policy": payload.participation_policy,
            "created_by": current_user.id,
        }
        if payload.idempotency_key:
            insert_data["idempotency_key"] = payload.idempotency_key

        try:
            created_res = supabase.table("family_activities").insert(insert_data).execute()
        except APIError as exc:
            msg = str(exc)
            if payload.participation_policy == "open" and ("participation_policy" in msg or "PGRST204" in msg or "42703" in msg):
                insert_data.pop("participation_policy", None)
                created_res = supabase.table("family_activities").insert(insert_data).execute()
            else:
                raise
        activity = created_res.data[0]
        now_iso = datetime.now(timezone.utc).isoformat()

        for uid in unique_participant_ids:
            is_creator = uid == current_user.id
            supabase.table("family_activity_participants").insert(
                {
                    "activity_id": activity["id"],
                    "user_id": uid,
                    "rsvp_status": "accepted" if is_creator else "pending",
                    "responded_at": now_iso if is_creator else None,
                }
            ).execute()

        return _hydrate_activities(supabase, [activity])[0]
    except APIError as exc:
        _handle_activity_db_error(exc)


@router.get("/{activity_id}", response_model=ActivityResponse)
async def get_family_activity(
    activity_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ActivityResponse:
    """Fetch a single activity if the user belongs to its family."""
    activity, _ = _load_activity_and_require_member(supabase, activity_id, current_user.id)
    return _hydrate_activities(supabase, [activity])[0]


@router.patch("/{activity_id}", response_model=ActivityResponse)
async def update_family_activity(
    activity_id: str,
    payload: ActivityUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ActivityResponse:
    """Update an activity (creator or family owner/admin only)."""
    activity, membership = _load_activity_and_require_member(supabase, activity_id, current_user.id)
    _require_creator_or_admin(activity, membership, current_user.id)

    updates: dict[str, object] = {}
    if payload.title is not None:
        trimmed = payload.title.strip()
        if not trimmed:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Title cannot be empty.")
        updates["title"] = trimmed
    if payload.description is not None:
        updates["description"] = payload.description.strip()
    if payload.category is not None:
        updates["category"] = payload.category
    if payload.activity_date is not None:
        updates["activity_date"] = payload.activity_date
    if payload.start_time is not None:
        updates["start_time"] = payload.start_time
    if payload.end_time is not None:
        updates["end_time"] = payload.end_time
    if payload.location is not None:
        updates["location"] = payload.location.strip() or None
    if payload.status is not None:
        updates["status"] = payload.status
    if payload.participation_policy is not None:
        updates["participation_policy"] = payload.participation_policy

    if not updates:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="No fields provided to update.")

    try:
        res = supabase.table("family_activities").update(updates).eq("id", activity_id).execute()
        return _hydrate_activities(supabase, res.data or [activity])[0]
    except APIError as exc:
        _handle_activity_db_error(exc)


@router.post("/{activity_id}/cancel", response_model=ActivityResponse)
async def cancel_family_activity(
    activity_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ActivityResponse:
    """Cancel an activity (creator or family owner/admin only)."""
    activity, membership = _load_activity_and_require_member(supabase, activity_id, current_user.id)
    _require_creator_or_admin(activity, membership, current_user.id)

    try:
        res = (
            supabase.table("family_activities")
            .update({"status": "cancelled"})
            .eq("id", activity_id)
            .execute()
        )
        return _hydrate_activities(supabase, res.data or [activity])[0]
    except APIError as exc:
        _handle_activity_db_error(exc)


@router.post("/{activity_id}/participants", response_model=ActivityResponse)
async def add_activity_participants(
    activity_id: str,
    payload: InviteParticipantsRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ActivityResponse:
    """Invite additional eligible family members (creator or family owner/admin only)."""
    activity, membership = _load_activity_and_require_member(supabase, activity_id, current_user.id)
    _require_creator_or_admin(activity, membership, current_user.id)
    if activity.get("status") == "cancelled":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot invite members to a cancelled activity.",
        )

    unique_ids = list(dict.fromkeys(payload.participant_ids))
    fam_members_res = (
        supabase.table("family_members")
        .select("user_id")
        .eq("family_id", activity["family_id"])
        .in_("user_id", unique_ids)
        .execute()
    )
    eligible_ids = {r["user_id"] for r in (fam_members_res.data or [])}
    if any(uid not in eligible_ids for uid in unique_ids):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot invite users who do not belong to this family.",
        )

    existing_res = (
        supabase.table("family_activity_participants")
        .select("user_id")
        .eq("activity_id", activity_id)
        .execute()
    )
    already_invited = {r["user_id"] for r in (existing_res.data or [])}

    for uid in unique_ids:
        if uid not in already_invited:
            supabase.table("family_activity_participants").insert(
                {
                    "activity_id": activity_id,
                    "user_id": uid,
                    "rsvp_status": "pending",
                }
            ).execute()

    return _hydrate_activities(supabase, [activity])[0]


@router.patch("/{activity_id}/participants/me", response_model=ActivityResponse)
async def respond_to_activity_invitation(
    activity_id: str,
    payload: RsvpUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ActivityResponse:
    """Allow an authorized family member to join, accept, or decline an activity."""
    activity, _ = _load_activity_and_require_member(supabase, activity_id, current_user.id)
    if activity.get("status") == "cancelled":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot respond to a cancelled activity.",
        )

    existing = (
        supabase.table("family_activity_participants")
        .select("id")
        .eq("activity_id", activity_id)
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        if existing.data:
            (
                supabase.table("family_activity_participants")
                .update({"rsvp_status": payload.rsvp_status, "responded_at": now_iso})
                .eq("activity_id", activity_id)
                .eq("user_id", current_user.id)
                .execute()
            )
        else:
            policy = activity.get("participation_policy") or "open"
            if policy == "invite_only":
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="This activity is invitation-only. Ask the creator or an admin to invite you.",
                )
            (
                supabase.table("family_activity_participants")
                .insert(
                    {
                        "activity_id": activity_id,
                        "user_id": current_user.id,
                        "rsvp_status": payload.rsvp_status,
                        "responded_at": now_iso,
                    }
                )
                .execute()
            )
    except APIError as exc:
        msg = str(exc)
        if payload.rsvp_status == "maybe" and ("23514" in msg or "rsvp_status" in msg):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Please run migration 015_message_replies_reactions_and_activity_maybe.sql to enable 'Maybe' RSVPs.",
            ) from exc
        _handle_activity_db_error(exc)
    return _hydrate_activities(supabase, [activity])[0]


@router.get("/{activity_id}/contributions", response_model=list[ActivityContributionResponse])
async def list_activity_contributions(
    activity_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[ActivityContributionResponse]:
    """List ideas, votes, notes, and completion entries for an authorized activity."""
    _load_activity_and_require_member(supabase, activity_id, current_user.id)
    try:
        res = (
            supabase.table("activity_contributions")
            .select("*")
            .eq("activity_id", activity_id)
            .order("created_at")
            .execute()
        )
    except APIError as exc:
        code = getattr(exc, "code", None)
        if code in ("PGRST204", "PGRST205", "42P01", "42703"):
            return []
        _handle_activity_db_error(exc)
        return []

    rows = res.data or []
    user_ids = sorted({r["user_id"] for r in rows if r.get("user_id")})
    profiles_map: dict[str, str] = {}
    if user_ids:
        prof_res = (
            supabase.table("profiles")
            .select("id, full_name, username")
            .in_("id", user_ids)
            .execute()
        )
        for p in prof_res.data or []:
            profiles_map[p["id"]] = p.get("full_name") or p.get("username") or "Member"

    return [
        ActivityContributionResponse(
            id=r["id"],
            activity_id=r["activity_id"],
            user_id=r["user_id"],
            user_name=profiles_map.get(r["user_id"], "Member"),
            contribution_type=r.get("contribution_type") or "idea",
            content=r.get("content") or "",
            option_key=r.get("option_key"),
            created_at=str(r.get("created_at") or ""),
        )
        for r in rows
    ]


@router.post(
    "/{activity_id}/contributions",
    response_model=ActivityContributionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_activity_contribution(
    activity_id: str,
    payload: ActivityContributionCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ActivityContributionResponse:
    """Allow an authorized family member to contribute an idea, vote, note, or completion."""
    activity, _ = _load_activity_and_require_member(supabase, activity_id, current_user.id)
    if activity.get("status") == "cancelled":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot contribute to a cancelled activity.",
        )

    try:
        ins = (
            supabase.table("activity_contributions")
            .insert(
                {
                    "activity_id": activity_id,
                    "user_id": current_user.id,
                    "contribution_type": payload.contribution_type,
                    "content": payload.content.strip(),
                    "option_key": payload.option_key.strip() if payload.option_key else None,
                }
            )
            .execute()
        )
    except APIError as exc:
        _handle_activity_db_error(exc)
        raise

    row = (ins.data or [{}])[0]
    prof_res = (
        supabase.table("profiles")
        .select("full_name, username")
        .eq("id", current_user.id)
        .limit(1)
        .execute()
    )
    user_name = "Member"
    if prof_res.data:
        user_name = (
            prof_res.data[0].get("full_name")
            or prof_res.data[0].get("username")
            or "Member"
        )

    return ActivityContributionResponse(
        id=row.get("id") or "",
        activity_id=activity_id,
        user_id=current_user.id,
        user_name=user_name,
        contribution_type=row.get("contribution_type") or payload.contribution_type,
        content=row.get("content") or payload.content.strip(),
        option_key=row.get("option_key"),
        created_at=str(row.get("created_at") or datetime.now(timezone.utc).isoformat()),
    )


@router.post("/{activity_id}/complete", response_model=ActivityResponse)
async def complete_family_activity(
    activity_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ActivityResponse:
    """Mark an activity as completed (creator or family owner/admin only)."""
    activity, membership = _load_activity_and_require_member(supabase, activity_id, current_user.id)
    _require_creator_or_admin(activity, membership, current_user.id)
    if activity.get("status") == "cancelled":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot complete a cancelled activity.",
        )

    upd = (
        supabase.table("family_activities")
        .update({"status": "completed"})
        .eq("id", activity_id)
        .execute()
    )
    updated_row = (upd.data or [activity])[0]
    return _hydrate_activities(supabase, [updated_row])[0]


def _activity_polls(supabase: Client, activity_id: str, user_id: str) -> list[ActivityPollResponse]:
    rows = (supabase.table("activity_polls").select("*").eq("activity_id", activity_id)
            .order("created_at").execute().data or [])
    if not rows:
        return []
    votes = (supabase.table("activity_poll_votes").select("*")
             .in_("poll_id", [row["id"] for row in rows]).execute().data or [])
    results = []
    for row in rows:
        counts = [0] * len(row["options"])
        mine = None
        for vote in votes:
            if vote["poll_id"] != row["id"]:
                continue
            index = vote["option_index"]
            if 0 <= index < len(counts):
                counts[index] += 1
                if vote["user_id"] == user_id:
                    mine = index
        results.append(ActivityPollResponse(id=row["id"], kind=row["kind"], question=row["question"],
                                            options=row["options"], counts=counts, my_vote=mine))
    return results


def _handle_poll_db_error(exc: APIError) -> None:
    if getattr(exc, "code", None) in ("PGRST204", "PGRST205", "42P01", "42703"):
        raise HTTPException(status_code=503, detail="Activity polls require migration 017_activity_polls.sql.") from exc
    _handle_activity_db_error(exc)


@router.get("/{activity_id}/polls", response_model=list[ActivityPollResponse])
async def list_activity_polls(activity_id: str, current_user: AuthenticatedUser = Depends(get_current_user),
                              supabase: Client = Depends(get_supabase_admin)) -> list[ActivityPollResponse]:
    _load_activity_and_require_member(supabase, activity_id, current_user.id)
    try:
        return _activity_polls(supabase, activity_id, current_user.id)
    except APIError as exc:
        _handle_poll_db_error(exc)
        raise


@router.post("/{activity_id}/polls", response_model=ActivityPollResponse, status_code=201)
async def create_activity_poll(activity_id: str, payload: ActivityPollCreateRequest,
                               current_user: AuthenticatedUser = Depends(get_current_user),
                               supabase: Client = Depends(get_supabase_admin)) -> ActivityPollResponse:
    activity, _ = _load_activity_and_require_member(supabase, activity_id, current_user.id)
    if activity.get("status") in ("cancelled", "completed"):
        raise HTTPException(status_code=400, detail="This activity is closed.")
    try:
        row = supabase.table("activity_polls").insert({
            "activity_id": activity_id, "kind": payload.kind, "question": payload.question,
            "options": payload.options, "created_by": current_user.id,
        }).execute().data[0]
        return ActivityPollResponse(id=row["id"], kind=payload.kind, question=payload.question,
                                    options=payload.options, counts=[0] * len(payload.options))
    except APIError as exc:
        _handle_poll_db_error(exc)
        raise


@router.put("/{activity_id}/polls/{poll_id}/vote", response_model=list[ActivityPollResponse])
async def vote_activity_poll(activity_id: str, poll_id: str, payload: ActivityPollVoteRequest,
                             current_user: AuthenticatedUser = Depends(get_current_user),
                             supabase: Client = Depends(get_supabase_admin)) -> list[ActivityPollResponse]:
    activity, _ = _load_activity_and_require_member(supabase, activity_id, current_user.id)
    if activity.get("status") in ("cancelled", "completed"):
        raise HTTPException(status_code=400, detail="This activity is closed.")
    try:
        row = (supabase.table("activity_polls").select("options").eq("id", poll_id)
               .eq("activity_id", activity_id).limit(1).execute().data or [])
        if not row:
            raise HTTPException(status_code=404, detail="Poll not found.")
        if payload.option_index >= len(row[0]["options"]):
            raise HTTPException(status_code=422, detail="Invalid poll option.")
        supabase.table("activity_poll_votes").upsert({
            "poll_id": poll_id, "user_id": current_user.id, "option_index": payload.option_index,
        }, on_conflict="poll_id,user_id").execute()
        return _activity_polls(supabase, activity_id, current_user.id)
    except APIError as exc:
        _handle_poll_db_error(exc)
        raise
