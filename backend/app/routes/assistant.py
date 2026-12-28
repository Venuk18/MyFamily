import os
import time
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.schemas_catchup import (
    AssistantChatRequest,
    AssistantChatResponse,
    AssistantConversationSummary,
    AssistantDirectMessageResponse,
    AssistantDirectReplyRequest,
    AssistantDirectReplyResponse,
    AssistantExecuteRequest,
    AssistantExecuteResponse,
    BondingInsightsResponse,
    FamilyMessageDraftRequest,
    FamilyMessageDraftResponse,
    ExperiencePreferencesResponse,
    ExperiencePreferencesUpdateRequest,
    ProactiveFeedbackRequest,
    ProactiveHomeBriefResponse,
    ProactivePauseRequest,
    ProactiveSchedulerHealthResponse,
    ProactiveSchedulerRunResponse,
    ProactiveSuggestionResponse,
    ShareExperienceRequest,
    ShareExperienceResponse,
    StoryContributeRequest,
    StoryResponse,
)
from app.services.assistant.agent_orchestrator import _map_sarvam_http_error, orchestrate_assistant_turn
from app.services.assistant.family_message_draft import draft_family_message
from app.services.sarvam import SarvamAPIError, SarvamConfigError, SarvamRateLimitError, SarvamTimeoutError, SarvamMalformedResponseError
from app.services.assistant.experience_executor import execute_stored_proposal
from app.services.assistant.preference_service import (
    get_member_preferences,
    upsert_member_preferences,
)
from app.services.assistant.proactive_companion import (
    deliver_proactive_message,
    get_assistant_messages,
    list_assistant_conversations,
    mark_assistant_conversation_read,
    pause_proactive_companion,
    persist_assistant_chat_turn,
    reply_to_assistant_conversation,
    share_experience_to_family_group,
    start_new_assistant_session,
)
from app.services.assistant.proactive_scheduler import (
    get_scheduler_health,
    run_proactive_scheduler_cycle,
)
from app.services.assistant.proactive_suggestions import (
    build_proactive_home_brief,
    evaluate_proactive_suggestion,
    get_bonding_insights,
    record_suggestion_feedback,
)
from app.services.assistant.story_service import contribute_to_story, list_family_stories
from app.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/v1/assistant", tags=["assistant"])

ASSISTANT_RATE_LIMIT_MAX = 20
ASSISTANT_RATE_LIMIT_WINDOW = 60.0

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
    """Answer natural-language questions and orchestrate experiences scoped strictly to an authorized family."""
    _enforce_assistant_rate_limit(current_user.id)
    result = await orchestrate_assistant_turn(
        supabase,
        payload=payload,
        current_user=current_user,
    )
    if payload.family_id:
        persist_assistant_chat_turn(
            supabase,
            user_id=current_user.id,
            family_id=payload.family_id,
            question=payload.question,
            response=result,
        )
    return result


@router.post("/family-message/draft", response_model=FamilyMessageDraftResponse)
async def post_family_message_draft(
    payload: FamilyMessageDraftRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> FamilyMessageDraftResponse:
    """Prepare a private message for review. This endpoint never sends it."""
    _enforce_assistant_rate_limit(current_user.id)
    try:
        return await draft_family_message(
            supabase, family_id=payload.family_id, user_id=current_user.id,
            instruction=payload.instruction,
        )
    except (SarvamAPIError, SarvamConfigError, SarvamRateLimitError, SarvamTimeoutError, SarvamMalformedResponseError) as exc:
        raise _map_sarvam_http_error(exc) from exc


@router.post("/execute", response_model=AssistantExecuteResponse)
async def assistant_execute(
    payload: AssistantExecuteRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> AssistantExecuteResponse:
    """Execute a server-stored, user-confirmed experience proposal."""
    return await execute_stored_proposal(
        supabase,
        proposal_id=payload.proposal_id,
        current_user=current_user,
        invited_user_ids=payload.invited_user_ids,
        activity_date=payload.activity_date,
        title_override=payload.title,
    )


@router.get("/stories", response_model=list[StoryResponse])
async def get_family_stories(
    family_id: str = Query(min_length=1, max_length=120),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[StoryResponse]:
    """List collaborative stories belonging to an authorized family/group."""
    return list_family_stories(supabase, family_id=family_id, user_id=current_user.id)


@router.post("/stories/{story_id}/contribute", response_model=StoryResponse)
async def post_story_contribution(
    story_id: str,
    payload: StoryContributeRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> StoryResponse:
    """Add a member contribution (and optional AI continuation) to an authorized story."""
    return await contribute_to_story(
        supabase,
        story_id=story_id,
        user_id=current_user.id,
        payload=payload,
    )


@router.get("/preferences", response_model=ExperiencePreferencesResponse)
async def get_preferences(
    family_id: str = Query(min_length=1, max_length=120),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ExperiencePreferencesResponse:
    """Get explicit experience and proactivity preferences for the current member."""
    return get_member_preferences(supabase, user_id=current_user.id, family_id=family_id)


@router.put("/preferences", response_model=ExperiencePreferencesResponse)
async def update_preferences(
    payload: ExperiencePreferencesUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ExperiencePreferencesResponse:
    """Update explicit experience and proactivity preferences for the current member."""
    return upsert_member_preferences(supabase, user_id=current_user.id, payload=payload)


@router.get("/proactive", response_model=ProactiveSuggestionResponse)
async def get_proactive(
    family_id: str = Query(min_length=1, max_length=120),
    timezone: str | None = Query(default=None, max_length=80),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ProactiveSuggestionResponse:
    """Return an explainable proactive suggestion when opted in and outside quiet hours/cooldown."""
    return evaluate_proactive_suggestion(
        supabase,
        user_id=current_user.id,
        family_id=family_id,
        timezone_name=timezone,
    )


@router.post("/proactive/feedback")
async def post_proactive_feedback(
    payload: ProactiveFeedbackRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict[str, str]:
    """Record explicit member feedback (accepted, dismissed, snoozed, useful/not_useful) for a proactive suggestion."""
    return record_suggestion_feedback(supabase, user_id=current_user.id, payload=payload)


@router.get("/proactive/conversations", response_model=list[AssistantConversationSummary])
async def get_proactive_conversations(
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[AssistantConversationSummary]:
    """List the authenticated user's MyFamily Assistant direct conversations."""
    return list_assistant_conversations(supabase, user_id=current_user.id)


@router.get(
    "/proactive/conversations/{family_id}/messages",
    response_model=list[AssistantDirectMessageResponse],
)
async def get_proactive_conversation_messages(
    family_id: str,
    mark_read: bool = Query(default=False),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[AssistantDirectMessageResponse]:
    """Retrieve messages in the user's assistant-initiated conversation for an authorized family."""
    return get_assistant_messages(
        supabase,
        user_id=current_user.id,
        family_id=family_id,
        mark_read=mark_read,
    )


@router.post(
    "/proactive/conversations/{family_id}/reply",
    response_model=AssistantDirectReplyResponse,
)
async def post_proactive_conversation_reply(
    family_id: str,
    payload: AssistantDirectReplyRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> AssistantDirectReplyResponse:
    """Reply to an assistant-initiated direct conversation with full multi-turn context."""
    _enforce_assistant_rate_limit(current_user.id)
    return await reply_to_assistant_conversation(
        supabase,
        current_user=current_user,
        family_id=family_id,
        content=payload.content,
        timezone_name=payload.timezone,
    )


@router.post(
    "/proactive/conversations/{family_id}/read",
    response_model=AssistantConversationSummary,
)
async def post_proactive_conversation_read(
    family_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> AssistantConversationSummary:
    """Mark unread assistant messages in a family conversation as read."""
    return mark_assistant_conversation_read(
        supabase,
        user_id=current_user.id,
        family_id=family_id,
    )


@router.post("/proactive/conversations/{family_id}/new-session")
async def post_new_assistant_session(
    family_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict[str, str]:
    """Start a fresh assistant topic/session while preserving saved message history."""
    return start_new_assistant_session(
        supabase,
        user_id=current_user.id,
        family_id=family_id,
    )


@router.post("/proactive/deliver")
async def post_deliver_proactive_for_self(
    family_id: str = Query(min_length=1, max_length=120),
    timezone: str | None = Query(default=None, max_length=80),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict[str, object]:
    """Evaluate and deliver an eligible proactive DM into the user's assistant conversation."""
    ev = evaluate_proactive_suggestion(
        supabase,
        user_id=current_user.id,
        family_id=family_id,
        timezone_name=timezone,
    )
    if ev.suggestion is None:
        return {"delivered": False, "suppressed_reason": ev.suppressed_reason}
    msg = deliver_proactive_message(
        supabase,
        user_id=current_user.id,
        family_id=family_id,
        suggestion=ev.suggestion,
    )
    return {
        "delivered": msg is not None,
        "message": msg.model_dump() if msg else None,
        "suppressed_reason": None if msg else "duplicate",
    }


@router.post("/proactive/pause")
async def post_pause_proactive(
    payload: ProactivePauseRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict[str, object]:
    """Pause or resume autonomous proactive direct messages for a family."""
    return pause_proactive_companion(
        supabase,
        user_id=current_user.id,
        family_id=payload.family_id,
        paused=payload.paused,
        pause_hours=payload.pause_hours,
    )


@router.post("/proactive/run-scheduled", response_model=ProactiveSchedulerRunResponse)
async def post_run_proactive_scheduler(
    window_key: str | None = Query(default=None, max_length=80),
    x_cron_secret: str | None = Header(default=None),
    supabase: Client = Depends(get_supabase_admin),
) -> ProactiveSchedulerRunResponse:
    """
    Execute one scheduled proactive evaluation cycle across opted-in users.
    Protected by PROACTIVE_CRON_SECRET in production and distributed-locked via proactive_scheduler_runs.
    """
    expected_secret = os.getenv("PROACTIVE_CRON_SECRET", "").strip()
    if expected_secret:
        if x_cron_secret != expected_secret:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid scheduler secret.",
            )
    elif os.getenv("APP_ENV", "development").lower() == "production":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="PROACTIVE_CRON_SECRET must be configured in production.",
        )

    return run_proactive_scheduler_cycle(supabase, window_key=window_key)


@router.get("/proactive/scheduler/health", response_model=ProactiveSchedulerHealthResponse)
async def get_proactive_scheduler_health(
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ProactiveSchedulerHealthResponse:
    """Report background proactive scheduler status and recent runs."""
    return get_scheduler_health(supabase)


@router.get("/proactive/home-brief", response_model=ProactiveHomeBriefResponse)
async def get_proactive_home_brief(
    timezone: str | None = Query(default=None, max_length=80),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ProactiveHomeBriefResponse:
    """Return a concise login/home brief for the floating assistant popup."""
    return build_proactive_home_brief(
        supabase,
        user_id=current_user.id,
        timezone_name=timezone,
    )


@router.post("/proactive/share-to-group", response_model=ShareExperienceResponse)
async def post_share_experience_to_group(
    payload: ShareExperienceRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> ShareExperienceResponse:
    """Post a user-confirmed personal reflection/experience to their family group chat."""
    return share_experience_to_family_group(
        supabase,
        user_id=current_user.id,
        payload=payload,
    )


@router.get("/bonding/insights", response_model=BondingInsightsResponse)
async def get_family_bonding_insights(
    family_id: str = Query(min_length=1, max_length=120),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> BondingInsightsResponse:
    """Return consent-aware family bonding participation and suggestion acceptance metrics."""
    return get_bonding_insights(
        supabase,
        user_id=current_user.id,
        family_id=family_id,
    )
