import logging
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from postgrest.exceptions import APIError
from pydantic import BaseModel, Field
from supabase import Client

logger = logging.getLogger(__name__)

from app.auth import AuthenticatedUser, get_current_user
from app.schemas_catchup import (
    CatchUpAskResponse,
    CatchUpMessageInput,
    CatchUpMode,
    CatchUpSummaryRequest,
    CatchUpSummaryResponse,
)
from app.services.catchup import answer_catchup_question, generate_catchup_summary
from app.services.sarvam import (
    SarvamAPIError,
    SarvamConfigError,
    SarvamRateLimitError,
    SarvamTimeoutError,
)
from app.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/v1/conversations", tags=["conversations"])


class CreateConversationRequest(BaseModel):
    kind: Literal["group", "direct"]
    title: str = Field(default="", max_length=100)
    family_id: str | None = None
    participant_ids: list[str] = Field(default_factory=list)


class SendMessageRequest(BaseModel):
    content: str = Field(default="", max_length=4000)
    attachment_url: str | None = Field(default=None, max_length=1000)
    attachment_type: Literal["image", "file", "voice"] | None = None
    attachment_name: str | None = Field(default=None, max_length=255)
    reply_to_message_id: str | None = Field(default=None, max_length=120)


class ToggleReactionRequest(BaseModel):
    emoji: str = Field(min_length=1, max_length=16)


class MarkReadRequest(BaseModel):
    last_read_message_id: str | None = None


class AuthorizedCatchUpSummaryRequest(BaseModel):
    mode: CatchUpMode = "quick"
    days_away: int = Field(default=3, ge=0, le=365)


class AuthorizedCatchUpAskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=600)


def _require_participant(supabase: Client, conversation_id: str, user_id: str) -> dict:
    try:
        res = (
            supabase.table("conversation_participants")
            .select("conversation_id, user_id, last_read_at, last_read_message_id")
            .eq("conversation_id", conversation_id)
            .eq("user_id", user_id)
            .limit(1)
            .execute()
        )
    except APIError as exc:
        logger.error("Supabase conversations error (code=%s): %s", getattr(exc, "code", None), getattr(exc, "message", str(exc)))
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Messaging tables are not initialized. Run migration 004_groups_and_messaging.sql.",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this conversation.",
        )
    return res.data[0]


@router.get("")
async def list_my_conversations(
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[dict]:
    """List conversations the authenticated user participates in with accurate unread counts."""
    try:
        my_parts = (
            supabase.table("conversation_participants")
            .select("conversation_id, last_read_at, last_read_message_id")
            .eq("user_id", current_user.id)
            .execute()
        )
    except APIError as exc:
        logger.error("Supabase conversations error (code=%s): %s", getattr(exc, "code", None), getattr(exc, "message", str(exc)))
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Messaging tables are not initialized. Run migration 004_groups_and_messaging.sql.",
        ) from exc

    if not my_parts.data:
        return []

    read_by_conv = {row["conversation_id"]: row["last_read_at"] for row in my_parts.data}
    conv_ids = list(read_by_conv.keys())

    convs_res = (
        supabase.table("conversations")
        .select("id, family_id, kind, title, created_by, created_at, updated_at")
        .in_("id", conv_ids)
        .order("updated_at", desc=True)
        .execute()
    )

    all_parts_res = (
        supabase.table("conversation_participants")
        .select("conversation_id, user_id, last_read_at, last_read_message_id")
        .in_("conversation_id", conv_ids)
        .execute()
    )
    user_ids = list({row["user_id"] for row in (all_parts_res.data or [])})
    profiles_res = (
        supabase.table("profiles")
        .select("id, username, full_name, avatar_url")
        .in_("id", user_ids)
        .execute()
    )
    profile_by_id = {p["id"]: p for p in (profiles_res.data or [])}

    parts_by_conv: dict[str, list[dict]] = {}
    for part in all_parts_res.data or []:
        prof = profile_by_id.get(part["user_id"], {})
        parts_by_conv.setdefault(part["conversation_id"], []).append(
            {
                "user_id": part["user_id"],
                "username": prof.get("username"),
                "full_name": prof.get("full_name") or "Member",
                "avatar_url": prof.get("avatar_url"),
                "last_read_at": part["last_read_at"],
                "last_read_message_id": part.get("last_read_message_id"),
            }
        )

    msgs_res = (
        supabase.table("messages")
        .select("id, conversation_id, sender_id, content, attachment_type, created_at")
        .in_("conversation_id", conv_ids)
        .order("created_at", desc=True)
        .limit(500)
        .execute()
    )

    last_msg_by_conv: dict[str, dict] = {}
    unread_by_conv: dict[str, int] = {cid: 0 for cid in conv_ids}
    for msg in msgs_res.data or []:
        cid = msg["conversation_id"]
        if cid not in last_msg_by_conv:
            prof = profile_by_id.get(msg["sender_id"], {})
            last_msg_by_conv[cid] = {
                **msg,
                "sender_name": prof.get("full_name") or "Member",
            }
        my_last_read = read_by_conv.get(cid, "1970-01-01T00:00:00Z")
        if msg["sender_id"] != current_user.id and msg["created_at"] > my_last_read:
            unread_by_conv[cid] = unread_by_conv.get(cid, 0) + 1

    results: list[dict] = []
    for conv in convs_res.data or []:
        cid = conv["id"]
        participants = parts_by_conv.get(cid, [])
        display_title = conv["title"]
        if conv["kind"] == "direct":
            other = next((p for p in participants if p["user_id"] != current_user.id), None)
            if other:
                display_title = other["full_name"]

        results.append(
            {
                **conv,
                "title": display_title,
                "participants": participants,
                "last_message": last_msg_by_conv.get(cid),
                "unread_count": unread_by_conv.get(cid, 0),
            }
        )
    return results


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_conversation(
    payload: CreateConversationRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict:
    """Create a group conversation (within an authorized family/friends space) or a direct chat."""
    unique_participants = list(dict.fromkeys([current_user.id, *payload.participant_ids]))

    if payload.kind == "direct":
        if len(unique_participants) != 2:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="You cannot start a direct chat with yourself. Select another MyFamily user.",
            )
        other_id = [uid for uid in unique_participants if uid != current_user.id][0]
        if payload.family_id:
            membership = (
                supabase.table("family_members").select("user_id")
                .eq("family_id", payload.family_id)
                .in_("user_id", [current_user.id, other_id]).execute().data or []
            )
            if {row["user_id"] for row in membership} != {current_user.id, other_id}:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Both people must belong to this family.",
                )
        peer_check = (
            supabase.table("profiles")
            .select("id")
            .eq("id", other_id)
            .limit(1)
            .execute()
        )
        if not peer_check.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Target user does not exist.",
            )
        # Reuse existing direct conversation if one already exists between these two users
        my_convs = (
            supabase.table("conversation_participants")
            .select("conversation_id")
            .eq("user_id", current_user.id)
            .execute()
        )
        other_convs = (
            supabase.table("conversation_participants")
            .select("conversation_id")
            .eq("user_id", other_id)
            .execute()
        )
        shared_ids = list(
            {r["conversation_id"] for r in (my_convs.data or [])}
            & {r["conversation_id"] for r in (other_convs.data or [])}
        )
        if shared_ids:
            existing_dm = (
                supabase.table("conversations")
                .select("id, family_id, kind, title, created_by, created_at")
                .in_("id", shared_ids)
                .eq("kind", "direct")
                .limit(1)
                .execute()
            )
            if existing_dm.data:
                return existing_dm.data[0]
    else:
        if not payload.title.strip():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Group conversation title is required.",
            )
        if payload.family_id:
            membership = (
                supabase.table("family_members")
                .select("id")
                .eq("family_id", payload.family_id)
                .eq("user_id", current_user.id)
                .limit(1)
                .execute()
            )
            if not membership.data:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You are not a member of this group.",
                )

    created = (
        supabase.table("conversations")
        .insert(
            {
                "family_id": payload.family_id,
                "kind": payload.kind,
                "title": payload.title.strip() or "Direct Message",
                "created_by": current_user.id,
            }
        )
        .execute()
    )
    conv = created.data[0]
    now_iso = datetime.now(timezone.utc).isoformat()
    for uid in unique_participants:
        supabase.table("conversation_participants").insert(
            {
                "conversation_id": conv["id"],
                "user_id": uid,
                "last_read_at": now_iso if uid == current_user.id else "1970-01-01T00:00:00Z",
            }
        ).execute()
    return conv


@router.get("/{conversation_id}/messages")
async def list_messages(
    conversation_id: str,
    limit: int = Query(default=50, ge=1, le=200),
    before: str | None = Query(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[dict]:
    """Fetch paginated messages for an authorized conversation."""
    _require_participant(supabase, conversation_id, current_user.id)

    try:
        query = (
            supabase.table("messages")
            .select(
                "id, conversation_id, sender_id, content, attachment_url, attachment_type, "
                "attachment_name, reply_to_message_id, reactions, created_at"
            )
            .eq("conversation_id", conversation_id)
            .order("created_at", desc=True)
            .limit(limit)
        )
        if before:
            query = query.lt("created_at", before)
        res = query.execute()
    except APIError as exc:
        if getattr(exc, "code", None) in ("42703", "PGRST204"):
            fallback_query = (
                supabase.table("messages")
                .select(
                    "id, conversation_id, sender_id, content, attachment_url, attachment_type, "
                    "attachment_name, created_at"
                )
                .eq("conversation_id", conversation_id)
                .order("created_at", desc=True)
                .limit(limit)
            )
            if before:
                fallback_query = fallback_query.lt("created_at", before)
            res = fallback_query.execute()
        else:
            raise

    rows = list(reversed(res.data or []))
    row_by_id = {r["id"]: r for r in rows}
    missing_reply_ids = list(
        {
            r["reply_to_message_id"]
            for r in rows
            if r.get("reply_to_message_id") and r["reply_to_message_id"] not in row_by_id
        }
    )
    if missing_reply_ids:
        try:
            rep_res = (
                supabase.table("messages")
                .select("id, sender_id, content, attachment_type")
                .eq("conversation_id", conversation_id)
                .in_("id", missing_reply_ids)
                .execute()
            )
            for rr in rep_res.data or []:
                row_by_id[rr["id"]] = rr
        except APIError:
            pass

    sender_ids = list(
        {r["sender_id"] for r in rows}
        | {row_by_id[rid]["sender_id"] for rid in row_by_id if row_by_id[rid].get("sender_id")}
    )
    profiles_by_id: dict[str, dict] = {}
    if sender_ids:
        prof_res = (
            supabase.table("profiles")
            .select("id, username, full_name, avatar_url")
            .in_("id", sender_ids)
            .execute()
        )
        profiles_by_id = {p["id"]: p for p in (prof_res.data or [])}

    enriched: list[dict] = []
    for row in rows:
        reply_to = None
        rid = row.get("reply_to_message_id")
        if rid and rid in row_by_id:
            target = row_by_id[rid]
            t_sender = profiles_by_id.get(target["sender_id"], {})
            reply_to = {
                "id": target["id"],
                "sender_id": target["sender_id"],
                "sender_name": t_sender.get("full_name") or "Member",
                "content": (target.get("content") or "")[:140],
                "attachment_type": target.get("attachment_type"),
            }
        enriched.append(
            {
                **row,
                "reactions": row.get("reactions") if isinstance(row.get("reactions"), dict) else {},
                "reply_to": reply_to,
                "sender": profiles_by_id.get(row["sender_id"], {"id": row["sender_id"], "full_name": "Member"}),
            }
        )
    return enriched


@router.post("/{conversation_id}/messages", status_code=status.HTTP_201_CREATED)
async def send_message(
    conversation_id: str,
    payload: SendMessageRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict:
    """Send a persistent message as the authenticated user."""
    _require_participant(supabase, conversation_id, current_user.id)

    if not payload.content.strip() and not payload.attachment_url:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Message content or attachment is required.",
        )

    reply_preview: dict | None = None
    if payload.reply_to_message_id:
        target_res = (
            supabase.table("messages")
            .select("id, sender_id, content, attachment_type")
            .eq("id", payload.reply_to_message_id)
            .eq("conversation_id", conversation_id)
            .limit(1)
            .execute()
        )
        if not target_res.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Referenced message not found in this conversation.",
            )
        target = target_res.data[0]
        prof_res = (
            supabase.table("profiles")
            .select("full_name")
            .eq("id", target["sender_id"])
            .limit(1)
            .execute()
        )
        reply_preview = {
            "id": target["id"],
            "sender_id": target["sender_id"],
            "sender_name": (prof_res.data[0].get("full_name") if prof_res.data else None) or "Member",
            "content": (target.get("content") or "")[:140],
            "attachment_type": target.get("attachment_type"),
        }

    insert_data: dict[str, object] = {
        "conversation_id": conversation_id,
        "sender_id": current_user.id,
        "content": payload.content.strip(),
        "attachment_url": payload.attachment_url,
        "attachment_type": payload.attachment_type,
        "attachment_name": payload.attachment_name,
    }
    if payload.reply_to_message_id:
        insert_data["reply_to_message_id"] = payload.reply_to_message_id

    try:
        inserted = supabase.table("messages").insert(insert_data).execute()
    except APIError as exc:
        if "reply_to_message_id" in insert_data and getattr(exc, "code", None) in ("42703", "PGRST204"):
            insert_data.pop("reply_to_message_id", None)
            inserted = supabase.table("messages").insert(insert_data).execute()
        else:
            raise

    msg = inserted.data[0]
    now_iso = msg["created_at"]

    supabase.table("conversations").update({"updated_at": now_iso}).eq("id", conversation_id).execute()
    supabase.table("conversation_participants").update(
        {"last_read_at": now_iso, "last_read_message_id": msg["id"]}
    ).eq("conversation_id", conversation_id).eq("user_id", current_user.id).execute()

    return {
        **msg,
        "reactions": msg.get("reactions") if isinstance(msg.get("reactions"), dict) else {},
        "reply_to": reply_preview,
        "sender": {
            "id": current_user.id,
            "full_name": current_user.full_name,
        },
    }


@router.post("/{conversation_id}/messages/{message_id}/reactions")
async def toggle_message_reaction(
    conversation_id: str,
    message_id: str,
    payload: ToggleReactionRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict:
    """Toggle an emoji reaction for the current user on an authorized message."""
    _require_participant(supabase, conversation_id, current_user.id)
    emoji = payload.emoji.strip()
    if not emoji:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Emoji is required.")

    try:
        res = (
            supabase.table("messages")
            .select("id, reactions")
            .eq("id", message_id)
            .eq("conversation_id", conversation_id)
            .limit(1)
            .execute()
        )
    except APIError as exc:
        if getattr(exc, "code", None) in ("42703", "PGRST204"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Run migration 015_message_replies_reactions_and_activity_maybe.sql to enable reactions.",
            ) from exc
        raise

    if not res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")

    raw_reactions = res.data[0].get("reactions")
    reactions: dict[str, list[str]] = (
        {k: list(v) for k, v in raw_reactions.items() if isinstance(v, list)}
        if isinstance(raw_reactions, dict)
        else {}
    )
    users = reactions.get(emoji, [])
    if current_user.id in users:
        users = [uid for uid in users if uid != current_user.id]
    else:
        users = [*users, current_user.id]
    if users:
        reactions[emoji] = users
    else:
        reactions.pop(emoji, None)

    try:
        supabase.table("messages").update({"reactions": reactions}).eq("id", message_id).execute()
    except APIError as exc:
        if getattr(exc, "code", None) in ("42703", "PGRST204"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Run migration 015_message_replies_reactions_and_activity_maybe.sql to enable reactions.",
            ) from exc
        raise

    return {"message_id": message_id, "reactions": reactions}


@router.post("/{conversation_id}/read")
async def mark_conversation_read(
    conversation_id: str,
    payload: MarkReadRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict:
    """Update the authenticated user's persistent read receipt for a conversation."""
    _require_participant(supabase, conversation_id, current_user.id)
    now_iso = datetime.now(timezone.utc).isoformat()
    updates: dict[str, str] = {"last_read_at": now_iso}
    if payload.last_read_message_id:
        updates["last_read_message_id"] = payload.last_read_message_id

    (
        supabase.table("conversation_participants")
        .update(updates)
        .eq("conversation_id", conversation_id)
        .eq("user_id", current_user.id)
        .execute()
    )
    return {"status": "ok", "last_read_at": now_iso}


def _load_authorized_catchup_context(
    supabase: Client, conversation_id: str, user_id: str
) -> tuple[str, list[CatchUpMessageInput]]:
    _require_participant(supabase, conversation_id, user_id)
    conv_res = (
        supabase.table("conversations")
        .select("id, title")
        .eq("id", conversation_id)
        .limit(1)
        .execute()
    )
    title = conv_res.data[0]["title"] if conv_res.data else "Conversation"
    msgs_res = (
        supabase.table("messages")
        .select("id, sender_id, content, attachment_type, attachment_name, created_at")
        .eq("conversation_id", conversation_id)
        .order("created_at", desc=True)
        .limit(80)
        .execute()
    )
    rows = list(reversed(msgs_res.data or []))
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Conversation has no messages to analyze.",
        )

    sender_ids = list({r["sender_id"] for r in rows})
    prof_res = (
        supabase.table("profiles")
        .select("id, full_name")
        .in_("id", sender_ids)
        .execute()
    )
    names = {p["id"]: p.get("full_name") or "Member" for p in (prof_res.data or [])}

    formatted = [
        CatchUpMessageInput(
            id=row["id"],
            sender_id=row["sender_id"],
            sender_name=names.get(row["sender_id"], "Member"),
            timestamp=row["created_at"],
            text=row.get("content") or "",
            attachment_summary=(
                f"{row['attachment_type']}: {row.get('attachment_name') or 'attachment'}"
                if row.get("attachment_type")
                else None
            ),
        )
        for row in rows
    ]
    return title, formatted


@router.post("/{conversation_id}/catchup/summary", response_model=CatchUpSummaryResponse)
async def authorized_catchup_summary(
    conversation_id: str,
    payload: AuthorizedCatchUpSummaryRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> CatchUpSummaryResponse:
    """Run Catch-Up AI strictly on authorized database messages for this user."""
    title, messages = _load_authorized_catchup_context(supabase, conversation_id, current_user.id)
    try:
        return await generate_catchup_summary(
            CatchUpSummaryRequest(
                conversation_id=conversation_id,
                conversation_title=title,
                mode=payload.mode,
                user_name=current_user.full_name or current_user.email,
                days_away=payload.days_away,
                messages=messages,
            )
        )
    except SarvamConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except SarvamRateLimitError as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)) from exc
    except SarvamTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except SarvamAPIError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


@router.post("/{conversation_id}/catchup/ask", response_model=CatchUpAskResponse)
async def authorized_catchup_ask(
    conversation_id: str,
    payload: AuthorizedCatchUpAskRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> CatchUpAskResponse:
    """Answer a follow-up question grounded strictly in authorized database messages."""
    title, messages = _load_authorized_catchup_context(supabase, conversation_id, current_user.id)
    from app.schemas_catchup import CatchUpAskRequest

    try:
        return await answer_catchup_question(
            CatchUpAskRequest(
                conversation_id=conversation_id,
                conversation_title=title,
                question=payload.question,
                user_name=current_user.full_name or current_user.email,
                messages=messages,
            )
        )
    except SarvamConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except SarvamRateLimitError as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)) from exc
    except SarvamTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except SarvamAPIError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
