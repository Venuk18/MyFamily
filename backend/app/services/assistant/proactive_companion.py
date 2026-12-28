import logging
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from postgrest.exceptions import APIError
from supabase import Client

from app.auth import AuthenticatedUser
from app.routes.activities import _require_family_member
from app.schemas_catchup import (
    AssistantChatRequest,
    AssistantChatResponse,
    AssistantConversationSummary,
    AssistantDirectMessageResponse,
    AssistantDirectReplyResponse,
    AssistantHistoryTurn,
    ExperiencePreferencesUpdateRequest,
    ProactiveSuggestionItem,
    ShareExperienceRequest,
    ShareExperienceResponse,
)
from app.services.assistant.agent_orchestrator import orchestrate_assistant_turn
from app.services.assistant.preference_service import (
    get_member_preferences,
    upsert_member_preferences,
)

logger = logging.getLogger(__name__)


def _handle_companion_db_error(exc: APIError) -> None:
    code = getattr(exc, "code", None)
    msg = getattr(exc, "message", str(exc))
    logger.error("Proactive companion DB error (code=%s): %s", code, msg)
    if code in ("PGRST204", "PGRST205", "42P01", "42703"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Proactive companion tables are not initialized. Run migration 013_proactive_companion_messaging.sql.",
        ) from exc
    raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Database error.") from exc


def get_or_create_assistant_conversation(
    supabase: Client,
    *,
    user_id: str,
    family_id: str,
) -> dict:
    """Fetch or create the dedicated MyFamily Assistant conversation for (user_id, family_id)."""
    _require_family_member(supabase, family_id, user_id)
    try:
        res = (
            supabase.table("assistant_conversations")
            .select("*")
            .eq("user_id", user_id)
            .eq("family_id", family_id)
            .limit(1)
            .execute()
        )
        if res.data:
            return res.data[0]
        ins = (
            supabase.table("assistant_conversations")
            .insert(
                {
                    "id": str(uuid.uuid4()),
                    "user_id": user_id,
                    "family_id": family_id,
                    "status": "active",
                    "unread_count": 0,
                }
            )
            .execute()
        )
        return (ins.data or [{}])[0]
    except APIError as exc:
        _handle_companion_db_error(exc)
        raise


def deliver_proactive_message(
    supabase: Client,
    *,
    user_id: str,
    family_id: str,
    suggestion: ProactiveSuggestionItem,
) -> AssistantDirectMessageResponse | None:
    """
    Persist an assistant-initiated direct message to (user_id, family_id).
    Idempotent on suggestion_key so the same suggestion is never sent twice.
    """
    _require_family_member(supabase, family_id, user_id)
    conv = get_or_create_assistant_conversation(supabase, user_id=user_id, family_id=family_id)
    conv_id = conv["id"]

    # Deduplication check
    try:
        existing_msg = (
            supabase.table("assistant_messages")
            .select("*")
            .eq("user_id", user_id)
            .eq("family_id", family_id)
            .eq("suggestion_key", suggestion.suggestion_key)
            .limit(1)
            .execute()
        )
        if existing_msg.data:
            return None
    except APIError as exc:
        _handle_companion_db_error(exc)

    now_iso = datetime.now(timezone.utc).isoformat()
    msg_id = str(uuid.uuid4())
    msg_row = {
        "id": msg_id,
        "conversation_id": conv_id,
        "user_id": user_id,
        "family_id": family_id,
        "sender_type": "assistant",
        "content": suggestion.message,
        "trigger_type": suggestion.trigger_type,
        "suggestion_key": suggestion.suggestion_key,
        "experience_type": suggestion.experience_type,
        "metadata_json": {
            "title": suggestion.title,
            "rationale": suggestion.rationale,
            "suggested_prompt": suggestion.suggested_prompt,
            "is_fictional": suggestion.is_fictional,
        },
        "delivery_status": "delivered",
        "created_at": now_iso,
    }
    try:
        ins = supabase.table("assistant_messages").insert(msg_row).execute()
        saved = (ins.data or [msg_row])[0]
        new_unread = int(conv.get("unread_count") or 0) + 1
        (
            supabase.table("assistant_conversations")
            .update(
                {
                    "unread_count": new_unread,
                    "active_trigger_type": suggestion.trigger_type,
                    "last_message_at": now_iso,
                }
            )
            .eq("id", conv_id)
            .execute()
        )
        # Record delivery event for cooldown/cap enforcement
        try:
            supabase.table("proactive_suggestion_events").insert(
                {
                    "user_id": user_id,
                    "family_id": family_id,
                    "suggestion_key": suggestion.suggestion_key,
                    "experience_type": suggestion.experience_type,
                    "trigger_type": suggestion.trigger_type,
                    "title": suggestion.title,
                    "rationale": suggestion.rationale,
                    "status": "delivered",
                    "delivered_at": now_iso,
                    "created_at": now_iso,
                }
            ).execute()
        except APIError:
            pass

        return AssistantDirectMessageResponse(
            id=saved.get("id") or msg_id,
            conversation_id=conv_id,
            family_id=family_id,
            sender_type="assistant",
            sender_name="MyFamily Assistant",
            content=saved.get("content") or suggestion.message,
            trigger_type=saved.get("trigger_type"),
            suggestion_key=saved.get("suggestion_key"),
            experience_type=saved.get("experience_type"),
            proposal_id=saved.get("proposal_id"),
            action_target=saved.get("action_target"),
            delivery_status="delivered",
            created_at=str(saved.get("created_at") or now_iso),
        )
    except APIError as exc:
        _handle_companion_db_error(exc)
        raise


def list_assistant_conversations(
    supabase: Client,
    *,
    user_id: str,
) -> list[AssistantConversationSummary]:
    """List all MyFamily Assistant conversations belonging to the authenticated user."""
    try:
        mem_rows = (
            supabase.table("family_members")
            .select("family_id")
            .eq("user_id", user_id)
            .execute()
            .data
            or []
        )
        allowed_fids = {r["family_id"] for r in mem_rows}
        if not allowed_fids:
            return []

        conv_rows = (
            supabase.table("assistant_conversations")
            .select("*")
            .eq("user_id", user_id)
            .order("last_message_at", desc=True)
            .execute()
            .data
            or []
        )
        conv_rows = [c for c in conv_rows if c.get("family_id") in allowed_fids]
        if not conv_rows:
            return []

        fam_rows = (
            supabase.table("families")
            .select("id, name")
            .in_("id", [c["family_id"] for c in conv_rows])
            .execute()
            .data
            or []
        )
        fam_names = {f["id"]: f["name"] for f in fam_rows}

        conv_ids = [c["id"] for c in conv_rows]
        msg_rows = (
            supabase.table("assistant_messages")
            .select("conversation_id, content, created_at")
            .in_("conversation_id", conv_ids)
            .order("created_at", desc=True)
            .execute()
            .data
            or []
        )
        last_preview: dict[str, str] = {}
        for m in msg_rows:
            cid = m.get("conversation_id")
            if cid and cid not in last_preview:
                last_preview[cid] = (m.get("content") or "")[:120]

        return [
            AssistantConversationSummary(
                id=c["id"],
                family_id=c["family_id"],
                family_name=fam_names.get(c["family_id"], "Your Group"),
                status=c.get("status") or "active",
                unread_count=int(c.get("unread_count") or 0),
                active_proposal_id=c.get("active_proposal_id"),
                active_trigger_type=c.get("active_trigger_type"),
                last_message_preview=last_preview.get(c["id"]),
                last_message_at=c.get("last_message_at"),
                last_read_at=c.get("last_read_at"),
            )
            for c in conv_rows
        ]
    except APIError as exc:
        code = getattr(exc, "code", None)
        if code in ("PGRST204", "PGRST205", "42P01", "42703"):
            return []
        _handle_companion_db_error(exc)
        return []


def mark_assistant_conversation_read(
    supabase: Client,
    *,
    user_id: str,
    family_id: str,
) -> AssistantConversationSummary:
    """Mark all assistant messages in (user_id, family_id) as read."""
    _require_family_member(supabase, family_id, user_id)
    conv = get_or_create_assistant_conversation(supabase, user_id=user_id, family_id=family_id)
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        (
            supabase.table("assistant_messages")
            .update({"delivery_status": "read", "read_at": now_iso})
            .eq("conversation_id", conv["id"])
            .eq("sender_type", "assistant")
            .eq("delivery_status", "delivered")
            .execute()
        )
        (
            supabase.table("assistant_conversations")
            .update({"unread_count": 0, "last_read_at": now_iso})
            .eq("id", conv["id"])
            .execute()
        )
    except APIError as exc:
        _handle_companion_db_error(exc)

    fam_res = supabase.table("families").select("name").eq("id", family_id).limit(1).execute()
    fam_name = fam_res.data[0]["name"] if fam_res.data else "Your Group"
    return AssistantConversationSummary(
        id=conv["id"],
        family_id=family_id,
        family_name=fam_name,
        status=conv.get("status") or "active",
        unread_count=0,
        active_proposal_id=conv.get("active_proposal_id"),
        active_trigger_type=conv.get("active_trigger_type"),
        last_message_at=conv.get("last_message_at"),
        last_read_at=now_iso,
    )


def get_assistant_messages(
    supabase: Client,
    *,
    user_id: str,
    family_id: str,
    mark_read: bool = False,
) -> list[AssistantDirectMessageResponse]:
    """Retrieve messages in the user's MyFamily Assistant conversation for an authorized family."""
    _require_family_member(supabase, family_id, user_id)
    try:
        conv_res = (
            supabase.table("assistant_conversations")
            .select("*")
            .eq("user_id", user_id)
            .eq("family_id", family_id)
            .limit(1)
            .execute()
        )
        if not conv_res.data:
            return []
        conv = conv_res.data[0]
        rows = (
            supabase.table("assistant_messages")
            .select("*")
            .eq("conversation_id", conv["id"])
            .order("created_at")
            .limit(100)
            .execute()
            .data
            or []
        )
    except APIError as exc:
        code = getattr(exc, "code", None)
        if code in ("PGRST204", "PGRST205", "42P01", "42703"):
            return []
        _handle_companion_db_error(exc)
        return []

    if mark_read and int(conv.get("unread_count") or 0) > 0:
        mark_assistant_conversation_read(supabase, user_id=user_id, family_id=family_id)

    return [
        AssistantDirectMessageResponse(
            id=r["id"],
            conversation_id=r["conversation_id"],
            family_id=r["family_id"],
            sender_type=r["sender_type"],
            sender_name="MyFamily Assistant" if r["sender_type"] == "assistant" else "You",
            content=r["content"],
            trigger_type=r.get("trigger_type"),
            suggestion_key=r.get("suggestion_key"),
            experience_type=r.get("experience_type"),
            proposal_id=r.get("proposal_id"),
            action_target=r.get("action_target"),
            metadata_json=r.get("metadata_json") if isinstance(r.get("metadata_json"), dict) else None,
            delivery_status=r.get("delivery_status") or "delivered",
            read_at=r.get("read_at"),
            created_at=str(r.get("created_at") or ""),
        )
        for r in rows
    ]


def persist_assistant_chat_turn(
    supabase: Client,
    *,
    user_id: str,
    family_id: str,
    question: str,
    response: AssistantChatResponse,
) -> None:
    """
    Persist a Family Assistant Q&A/orchestration turn into assistant_conversations
    and assistant_messages so history survives navigation, refresh, and re-login.
    Gracefully skips if migration 013 has not been applied yet.
    """
    try:
        conv = get_or_create_assistant_conversation(supabase, user_id=user_id, family_id=family_id)
        conv_id = conv["id"]
        user_ts = datetime.now(timezone.utc).isoformat()
        ai_ts = (datetime.now(timezone.utc) + timedelta(milliseconds=1)).isoformat()

        supabase.table("assistant_messages").insert(
            {
                "id": str(uuid.uuid4()),
                "conversation_id": conv_id,
                "user_id": user_id,
                "family_id": family_id,
                "sender_type": "user",
                "content": question.strip(),
                "delivery_status": "read",
                "read_at": user_ts,
                "created_at": user_ts,
            }
        ).execute()

        meta = {
            "family_id": response.family_id,
            "family_name": response.family_name,
            "found_in_family_data": response.found_in_family_data,
            "source_message_ids": response.source_message_ids,
            "sources": [s.model_dump() for s in response.sources],
            "findings": [f.model_dump() for f in response.findings],
            "game_proposal": response.game_proposal.model_dump() if response.game_proposal else None,
            "activity_proposal": response.activity_proposal.model_dump() if response.activity_proposal else None,
            "story_proposal": response.story_proposal.model_dump() if response.story_proposal else None,
            "task_proposal": response.task_proposal.model_dump() if response.task_proposal else None,
            "recommended_tasks": [t.model_dump() for t in response.recommended_tasks],
            "suggested_followups": response.suggested_followups,
            "intent": response.intent,
            "execution_status": response.execution_status,
            "model_used": response.model_used,
        }
        supabase.table("assistant_messages").insert(
            {
                "id": str(uuid.uuid4()),
                "conversation_id": conv_id,
                "user_id": user_id,
                "family_id": family_id,
                "sender_type": "assistant",
                "content": response.reply,
                "experience_type": response.experience_type,
                "proposal_id": response.proposal_id,
                "action_target": response.navigation_target,
                "metadata_json": meta,
                "delivery_status": "read",
                "read_at": ai_ts,
                "created_at": ai_ts,
            }
        ).execute()

        next_prop = None if response.execution_status == "executed" else response.proposal_id
        (
            supabase.table("assistant_conversations")
            .update(
                {
                    "unread_count": 0,
                    "active_proposal_id": next_prop,
                    "last_message_at": ai_ts,
                    "last_read_at": ai_ts,
                }
            )
            .eq("id", conv_id)
            .execute()
        )
    except HTTPException:
        pass
    except APIError as exc:
        logger.debug("Skipping assistant_messages persistence: %s", getattr(exc, "message", exc))


def start_new_assistant_session(
    supabase: Client,
    *,
    user_id: str,
    family_id: str,
) -> dict[str, str]:
    """Reset active proposal context for a fresh conversation thread without deleting history."""
    _require_family_member(supabase, family_id, user_id)
    conv = get_or_create_assistant_conversation(supabase, user_id=user_id, family_id=family_id)
    try:
        (
            supabase.table("assistant_conversations")
            .update({"active_proposal_id": None, "active_trigger_type": None})
            .eq("id", conv["id"])
            .execute()
        )
    except APIError as exc:
        _handle_companion_db_error(exc)
    return {"status": "new_session_ready", "conversation_id": conv["id"]}


async def reply_to_assistant_conversation(
    supabase: Client,
    *,
    current_user: AuthenticatedUser,
    family_id: str,
    content: str,
    timezone_name: str | None = None,
) -> AssistantDirectReplyResponse:
    """
    Handle a user reply in an assistant-initiated direct conversation:
    retains conversation history & active proposal context, routes through the
    existing orchestrate_assistant_turn agent brain, and persists both messages.
    """
    _require_family_member(supabase, family_id, current_user.id)
    conv = get_or_create_assistant_conversation(supabase, user_id=current_user.id, family_id=family_id)
    conv_id = conv["id"]
    now_iso = datetime.now(timezone.utc).isoformat()
    cleaned = content.strip()

    # Load prior turns for multi-turn context retention
    prior_rows = (
        supabase.table("assistant_messages")
        .select("*")
        .eq("conversation_id", conv_id)
        .order("created_at")
        .limit(20)
        .execute()
        .data
        or []
    )
    history: list[AssistantHistoryTurn] = []
    pending_user_q: str | None = None
    for r in prior_rows[-10:]:
        if r["sender_type"] == "user":
            pending_user_q = r["content"]
        else:
            history.append(
                AssistantHistoryTurn(
                    question=pending_user_q or "[Proactive companion check-in]",
                    reply=r["content"],
                )
            )
            pending_user_q = None

    # Mark last assistant message as replied
    last_assistant = next((r for r in reversed(prior_rows) if r["sender_type"] == "assistant"), None)
    if last_assistant:
        try:
            (
                supabase.table("assistant_messages")
                .update({"delivery_status": "replied"})
                .eq("id", last_assistant["id"])
                .execute()
            )
        except APIError:
            pass

    # Persist user message
    user_msg_id = str(uuid.uuid4())
    user_row = {
        "id": user_msg_id,
        "conversation_id": conv_id,
        "user_id": current_user.id,
        "family_id": family_id,
        "sender_type": "user",
        "content": cleaned,
        "delivery_status": "read",
        "read_at": now_iso,
        "created_at": now_iso,
    }
    supabase.table("assistant_messages").insert(user_row).execute()

    # Handle polite decline / snooze replies directly
    lowered = cleaned.lower().rstrip(".!?")
    if lowered in ("not today", "later", "no thanks", "maybe later", "skip"):
        reply_text = "No problem at all! I'll check back in another day. Let me know anytime you want to play or plan."
        ai_msg_id = str(uuid.uuid4())
        ai_now = datetime.now(timezone.utc).isoformat()
        ai_row = {
            "id": ai_msg_id,
            "conversation_id": conv_id,
            "user_id": current_user.id,
            "family_id": family_id,
            "sender_type": "assistant",
            "content": reply_text,
            "experience_type": "conversation",
            "delivery_status": "read",
            "read_at": ai_now,
            "created_at": ai_now,
        }
        supabase.table("assistant_messages").insert(ai_row).execute()
        supabase.table("assistant_conversations").update(
            {"unread_count": 0, "last_message_at": ai_now, "last_read_at": ai_now}
        ).eq("id", conv_id).execute()

        fam_res = supabase.table("families").select("name").eq("id", family_id).limit(1).execute()
        fam_name = fam_res.data[0]["name"] if fam_res.data else "Your Group"
        return AssistantDirectReplyResponse(
            conversation=AssistantConversationSummary(
                id=conv_id,
                family_id=family_id,
                family_name=fam_name,
                status=conv.get("status") or "active",
                unread_count=0,
                active_proposal_id=conv.get("active_proposal_id"),
                active_trigger_type=conv.get("active_trigger_type"),
                last_message_preview=reply_text[:120],
                last_message_at=ai_now,
                last_read_at=ai_now,
            ),
            user_message=AssistantDirectMessageResponse(
                id=user_msg_id,
                conversation_id=conv_id,
                family_id=family_id,
                sender_type="user",
                sender_name="You",
                content=cleaned,
                delivery_status="read",
                read_at=now_iso,
                created_at=now_iso,
            ),
            assistant_message=AssistantDirectMessageResponse(
                id=ai_msg_id,
                conversation_id=conv_id,
                family_id=family_id,
                sender_type="assistant",
                sender_name="MyFamily Assistant",
                content=reply_text,
                experience_type="conversation",
                delivery_status="read",
                read_at=ai_now,
                created_at=ai_now,
            ),
            execution_status="snoozed",
        )

    # Route through existing Agent Brain with active proposal context
    orchestrated = await orchestrate_assistant_turn(
        supabase,
        payload=AssistantChatRequest(
            family_id=family_id,
            question=cleaned,
            history=history,
            timezone=timezone_name,
            proposal_id=conv.get("active_proposal_id"),
        ),
        current_user=current_user,
    )

    ai_now = datetime.now(timezone.utc).isoformat()
    ai_msg_id = str(uuid.uuid4())
    ai_row = {
        "id": ai_msg_id,
        "conversation_id": conv_id,
        "user_id": current_user.id,
        "family_id": family_id,
        "sender_type": "assistant",
        "content": orchestrated.reply,
        "experience_type": orchestrated.experience_type,
        "proposal_id": orchestrated.proposal_id,
        "action_target": orchestrated.navigation_target,
        "delivery_status": "read",
        "read_at": ai_now,
        "created_at": ai_now,
    }
    supabase.table("assistant_messages").insert(ai_row).execute()

    next_proposal_id = orchestrated.proposal_id
    if orchestrated.execution_status == "executed":
        next_proposal_id = None

    (
        supabase.table("assistant_conversations")
        .update(
            {
                "unread_count": 0,
                "active_proposal_id": next_proposal_id,
                "last_message_at": ai_now,
                "last_read_at": ai_now,
            }
        )
        .eq("id", conv_id)
        .execute()
    )

    return AssistantDirectReplyResponse(
        conversation=AssistantConversationSummary(
            id=conv_id,
            family_id=family_id,
            family_name=orchestrated.family_name,
            status=conv.get("status") or "active",
            unread_count=0,
            active_proposal_id=next_proposal_id,
            active_trigger_type=conv.get("active_trigger_type"),
            last_message_preview=orchestrated.reply[:120],
            last_message_at=ai_now,
            last_read_at=ai_now,
        ),
        user_message=AssistantDirectMessageResponse(
            id=user_msg_id,
            conversation_id=conv_id,
            family_id=family_id,
            sender_type="user",
            sender_name="You",
            content=cleaned,
            delivery_status="read",
            read_at=now_iso,
            created_at=now_iso,
        ),
        assistant_message=AssistantDirectMessageResponse(
            id=ai_msg_id,
            conversation_id=conv_id,
            family_id=family_id,
            sender_type="assistant",
            sender_name="MyFamily Assistant",
            content=orchestrated.reply,
            experience_type=orchestrated.experience_type,
            proposal_id=orchestrated.proposal_id,
            action_target=orchestrated.navigation_target,
            delivery_status="read",
            read_at=ai_now,
            created_at=ai_now,
        ),
        proposal_id=orchestrated.proposal_id,
        navigation_target=orchestrated.navigation_target,
        execution_status=orchestrated.execution_status,
    )


def pause_proactive_companion(
    supabase: Client,
    *,
    user_id: str,
    family_id: str,
    paused: bool,
    pause_hours: int | None = None,
) -> dict[str, object]:
    """Pause or resume autonomous proactive messages for (user_id, family_id)."""
    _require_family_member(supabase, family_id, user_id)
    now_utc = datetime.now(timezone.utc)
    if paused:
        hours = pause_hours or 168
        paused_until = (now_utc + timedelta(hours=hours)).isoformat()
    else:
        paused_until = ""

    prefs = get_member_preferences(supabase, user_id=user_id, family_id=family_id)
    upsert_member_preferences(
        supabase,
        user_id=user_id,
        payload=ExperiencePreferencesUpdateRequest(
            family_id=family_id,
            proactive_enabled=prefs.proactive_enabled if paused else True,
            proactive_paused_until=paused_until if paused else "",
        ),
    )
    try:
        (
            supabase.table("assistant_conversations")
            .update({"status": "paused" if paused else "active"})
            .eq("user_id", user_id)
            .eq("family_id", family_id)
            .execute()
        )
    except APIError:
        pass
    return {"paused": paused, "proactive_paused_until": paused_until or None}


def share_experience_to_family_group(
    supabase: Client,
    *,
    user_id: str,
    payload: ShareExperienceRequest,
) -> ShareExperienceResponse:
    """
    Share a user's personal reflection/experience into their authorized family group chat
    only after explicit confirmation.
    """
    _require_family_member(supabase, payload.family_id, user_id)
    if not payload.confirmed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit confirmation is required before posting to the family group.",
        )

    cleaned = payload.content.strip()
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Experience content cannot be empty.",
        )

    conv_query = (
        supabase.table("conversations")
        .select("id, title, kind, family_id")
        .eq("family_id", payload.family_id)
        .eq("kind", "group")
    )
    if payload.conversation_id:
        conv_query = conv_query.eq("id", payload.conversation_id)
    conv_res = conv_query.limit(1).execute()
    if not conv_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No group conversation found for this family.",
        )
    conv = conv_res.data[0]
    conv_id = conv["id"]

    part = (
        supabase.table("conversation_participants")
        .select("id")
        .eq("conversation_id", conv_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not part.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a participant in this family group conversation.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    msg_id = str(uuid.uuid4())
    ins = (
        supabase.table("messages")
        .insert(
            {
                "id": msg_id,
                "conversation_id": conv_id,
                "sender_id": user_id,
                "content": cleaned,
                "created_at": now_iso,
            }
        )
        .execute()
    )
    saved = (ins.data or [{}])[0]
    try:
        supabase.table("conversations").update({"updated_at": now_iso}).eq("id", conv_id).execute()
    except APIError:
        pass

    return ShareExperienceResponse(
        shared=True,
        conversation_id=conv_id,
        message_id=saved.get("id") or msg_id,
        conversation_title=conv.get("title") or "Family Group",
    )
