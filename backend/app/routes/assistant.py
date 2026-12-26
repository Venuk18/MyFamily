import time
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, HTTPException, status
from postgrest.exceptions import APIError
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.schemas_catchup import (
    AssistantChatRequest,
    AssistantChatResponse,
    AssistantSourceReference,
    CatchUpMessageInput,
)
from app.services.catchup import answer_family_question
from app.services.sarvam import (
    SarvamAPIError,
    SarvamConfigError,
    SarvamRateLimitError,
    SarvamTimeoutError,
)
from app.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/v1/assistant", tags=["assistant"])

ASSISTANT_RATE_LIMIT_MAX = 20
ASSISTANT_RATE_LIMIT_WINDOW = 60.0
MAX_RETRIEVED_MESSAGES = 60

_assistant_rate_windows: dict[str, deque[float]] = defaultdict(deque)


def reset_assistant_rate_limit() -> None:
    """Clear in-memory rate limit state (intended for tests)."""
    _assistant_rate_windows.clear()


def _enforce_assistant_rate_limit(user_id: str) -> None:
    now = time.monotonic()
    window = _assistant_rate_windows[user_id]
    while window and now - window[0] > ASSISTANT_RATE_LIMIT_WINDOW:
        window.popleft()
    if len(window) >= ASSISTANT_RATE_LIMIT_MAX:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many assistant requests. Please wait a minute and try again.",
        )
    window.append(now)


@router.post("/chat", response_model=AssistantChatResponse)
async def assistant_chat(
    payload: AssistantChatRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> AssistantChatResponse:
    """Answer natural-language questions scoped strictly to an authorized family."""
    _enforce_assistant_rate_limit(current_user.id)

    # 1. Verify current_user belongs to the requested family_id
    membership_res = (
        supabase.table("family_members")
        .select("role")
        .eq("family_id", payload.family_id)
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )
    if not membership_res.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this family.",
        )

    # 2. Load family metadata & member names
    fam_res = (
        supabase.table("families")
        .select("id, name, description, kind")
        .eq("id", payload.family_id)
        .limit(1)
        .execute()
    )
    if not fam_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Family not found.")
    family_row = fam_res.data[0]

    fam_members_res = (
        supabase.table("family_members")
        .select("user_id")
        .eq("family_id", payload.family_id)
        .execute()
    )
    fam_member_ids = [r["user_id"] for r in (fam_members_res.data or [])]
    profiles_by_id: dict[str, str] = {}
    if fam_member_ids:
        prof_res = (
            supabase.table("profiles")
            .select("id, full_name")
            .in_("id", fam_member_ids)
            .execute()
        )
        profiles_by_id = {p["id"]: (p.get("full_name") or "Member") for p in (prof_res.data or [])}

    # 3. Retrieve ONLY conversations in this family where current_user is a participant
    authorized_messages: list[CatchUpMessageInput] = []
    source_lookup: dict[str, AssistantSourceReference] = {}

    try:
        fam_convs_res = (
            supabase.table("conversations")
            .select("id, title")
            .eq("family_id", payload.family_id)
            .execute()
        )
        fam_convs = fam_convs_res.data or []
        if fam_convs:
            fam_conv_ids = [c["id"] for c in fam_convs]
            title_by_conv = {c["id"]: c.get("title") or "Family Chat" for c in fam_convs}

            my_parts_res = (
                supabase.table("conversation_participants")
                .select("conversation_id")
                .eq("user_id", current_user.id)
                .in_("conversation_id", fam_conv_ids)
                .execute()
            )
            allowed_conv_ids = [r["conversation_id"] for r in (my_parts_res.data or [])]

            if allowed_conv_ids:
                msgs_res = (
                    supabase.table("messages")
                    .select("id, conversation_id, sender_id, content, created_at")
                    .in_("conversation_id", allowed_conv_ids)
                    .order("created_at", desc=True)
                    .limit(MAX_RETRIEVED_MESSAGES)
                    .execute()
                )
                rows = list(reversed(msgs_res.data or []))
                for row in rows:
                    content = (row.get("content") or "").strip()
                    if not content:
                        continue
                    sender_name = profiles_by_id.get(row["sender_id"], "Member")
                    conv_title = title_by_conv.get(row["conversation_id"], "Family Chat")
                    authorized_messages.append(
                        CatchUpMessageInput(
                            id=row["id"],
                            sender_id=row["sender_id"],
                            sender_name=sender_name,
                            timestamp=row["created_at"],
                            text=f"[{conv_title}] {content}",
                        )
                    )
                    source_lookup[row["id"]] = AssistantSourceReference(
                        message_id=row["id"],
                        conversation_id=row["conversation_id"],
                        conversation_title=conv_title,
                        sender_name=sender_name,
                        timestamp=row["created_at"],
                        snippet=content[:80] + ("…" if len(content) > 80 else ""),
                    )
    except APIError:
        # Gracefully continue with family metadata if messaging tables are unavailable
        pass

    # 3b. Load authorized family activities so assistant can answer activity/RSVP questions
    activities_lines: list[str] = []
    try:
        acts_res = (
            supabase.table("family_activities")
            .select("id, title, category, activity_date, start_time, location, status")
            .eq("family_id", payload.family_id)
            .order("activity_date")
            .limit(20)
            .execute()
        )
        act_rows = acts_res.data or []
        if act_rows:
            act_ids = [a["id"] for a in act_rows]
            part_res = (
                supabase.table("family_activity_participants")
                .select("activity_id, user_id, rsvp_status")
                .in_("activity_id", act_ids)
                .execute()
            )
            rsvps_by_act: dict[str, list[str]] = {}
            for p in (part_res.data or []):
                uname = profiles_by_id.get(p["user_id"], "Member")
                rsvps_by_act.setdefault(p["activity_id"], []).append(f"{uname}: {p['rsvp_status']}")

            for a in act_rows:
                rsvp_str = ", ".join(rsvps_by_act.get(a["id"], [])) or "no participants"
                activities_lines.append(
                    f"- {a['title']} ({a['category']}, status={a['status']}, date={a['activity_date']}, "
                    f"time={a.get('start_time') or 'TBD'}, location={a.get('location') or 'TBD'}) | RSVPs: {rsvp_str}"
                )
    except APIError:
        pass

    # 3c. Load authorized family tasks so assistant can answer task queries & propose updates
    tasks_lines: list[str] = []
    valid_task_ids: set[str] = set()
    try:
        tasks_res = (
            supabase.table("family_tasks")
            .select("id, title, status, priority, due_date, assigned_to")
            .eq("family_id", payload.family_id)
            .limit(40)
            .execute()
        )
        for t in tasks_res.data or []:
            valid_task_ids.add(t["id"])
            assignee_name = profiles_by_id.get(t["assigned_to"], "Unassigned") if t.get("assigned_to") else "Unassigned"
            tasks_lines.append(
                f"- [task_id: {t['id']}] {t['title']} (status={t['status']}, priority={t['priority']}, "
                f"due={t.get('due_date') or 'none'}, assigned_to={assignee_name})"
            )
    except APIError:
        pass

    member_directory = [{"id": uid, "name": name} for uid, name in profiles_by_id.items()]

    try:
        ans = await answer_family_question(
            family_id=payload.family_id,
            family_name=family_row["name"],
            family_description=family_row.get("description") or "",
            family_kind=family_row.get("kind") or "family",
            member_names=list(profiles_by_id.values()),
            member_directory=member_directory,
            activities_summary="\n".join(activities_lines),
            tasks_summary="\n".join(tasks_lines),
            valid_task_ids=valid_task_ids,
            user_name=current_user.full_name or current_user.email,
            question=payload.question,
            messages=authorized_messages,
            history=payload.history,
            timezone_name=payload.timezone,
        )
    except SarvamConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except SarvamRateLimitError as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)) from exc
    except SarvamTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except SarvamAPIError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    sources = [source_lookup[mid] for mid in ans.source_message_ids if mid in source_lookup]

    return AssistantChatResponse(
        family_id=payload.family_id,
        family_name=family_row["name"],
        question=payload.question,
        reply=ans.reply,
        found_in_family_data=ans.found_in_family_data,
        source_message_ids=ans.source_message_ids,
        sources=sources,
        findings=ans.findings,
        activity_proposal=ans.activity_proposal,
        task_proposal=ans.task_proposal,
        recommended_tasks=ans.recommended_tasks,
        suggested_followups=ans.suggested_followups,
        confidence_note=ans.confidence_note,
        model_used=ans.model_used,
    )
