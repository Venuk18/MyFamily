import time
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, HTTPException, Query, status
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.schemas_catchup import (
    AssistantChatRequest,
    AssistantChatResponse,
    AssistantExecuteRequest,
    AssistantExecuteResponse,
    ExperiencePreferencesResponse,
    ExperiencePreferencesUpdateRequest,
    ProactiveFeedbackRequest,
    ProactiveSuggestionResponse,
    StoryContributeRequest,
    StoryResponse,
)
from app.services.assistant.agent_orchestrator import orchestrate_assistant_turn
from app.services.assistant.experience_executor import execute_stored_proposal
from app.services.assistant.preference_service import (
    get_member_preferences,
    upsert_member_preferences,
)
from app.services.assistant.proactive_suggestions import (
    evaluate_proactive_suggestion,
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
    return await orchestrate_assistant_turn(
        supabase,
        payload=payload,
        current_user=current_user,
    )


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
    """Record explicit member feedback (accepted, dismissed, snoozed) for a proactive suggestion."""
    return record_suggestion_feedback(supabase, user_id=current_user.id, payload=payload)
