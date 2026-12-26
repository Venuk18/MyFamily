import time
import uuid
from dataclasses import dataclass, field
from datetime import date
from typing import Any

from fastapi import HTTPException, status
from supabase import Client

from app.auth import AuthenticatedUser
from app.routes.activities import _require_family_member, create_family_activity
from app.routes.games import create_game_session
from app.routes.tasks import create_family_task
from app.schemas_activities import ActivityCreateRequest
from app.schemas_catchup import (
    ActivityProposal,
    AssistantExecuteResponse,
    StoryProposal,
    TaskProposal,
)
from app.schemas_games import GameSessionCreateRequest, GeneratedGamePreview
from app.schemas_tasks import TaskCreateRequest
from app.services.assistant.story_service import save_story_proposal

PROPOSAL_TTL_SECONDS = 1800.0


@dataclass
class StoredProposal:
    proposal_id: str
    user_id: str
    family_id: str
    experience_type: str
    payload: Any
    created_at: float = field(default_factory=time.monotonic)
    idempotency_key: str = field(default_factory=lambda: f"prop-{uuid.uuid4()}")
    executed_result: AssistantExecuteResponse | None = None


_proposal_store: dict[str, StoredProposal] = {}


def reset_proposal_store() -> None:
    """Clear in-memory proposal store (intended for tests)."""
    _proposal_store.clear()


def _prune_expired() -> None:
    now = time.monotonic()
    expired = [pid for pid, p in _proposal_store.items() if now - p.created_at > PROPOSAL_TTL_SECONDS]
    for pid in expired:
        _proposal_store.pop(pid, None)


def store_proposal(
    *,
    user_id: str,
    family_id: str,
    experience_type: str,
    payload: Any,
) -> str:
    _prune_expired()
    pid = str(uuid.uuid4())
    _proposal_store[pid] = StoredProposal(
        proposal_id=pid,
        user_id=user_id,
        family_id=family_id,
        experience_type=experience_type,
        payload=payload,
    )
    return pid


def get_authorized_proposal(
    *,
    proposal_id: str,
    user_id: str,
    family_id: str | None = None,
) -> StoredProposal:
    _prune_expired()
    prop = _proposal_store.get(proposal_id)
    if prop is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Proposal not found or expired. Please generate a fresh proposal.",
        )
    if prop.user_id != user_id or (family_id is not None and prop.family_id != family_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to access or execute this proposal.",
        )
    return prop


async def execute_stored_proposal(
    supabase: Client,
    *,
    proposal_id: str,
    current_user: AuthenticatedUser,
    invited_user_ids: list[str] | None = None,
    activity_date: str | None = None,
    title_override: str | None = None,
) -> AssistantExecuteResponse:
    """
    Execute a server-stored, user-confirmed proposal through existing domain APIs.
    Idempotent on repeated confirmations; verifies membership and proposal ownership.
    """
    prop = get_authorized_proposal(proposal_id=proposal_id, user_id=current_user.id)
    _require_family_member(supabase, prop.family_id, current_user.id)

    if prop.executed_result is not None:
        return prop.executed_result

    if isinstance(prop.payload, GeneratedGamePreview):
        game_prev: GeneratedGamePreview = prop.payload
        invitees = invited_user_ids if invited_user_ids is not None else []
        created_game = await create_game_session(
            GameSessionCreateRequest(
                family_id=prop.family_id,
                title=(title_override or game_prev.title).strip()[:140],
                description=game_prev.description,
                category=game_prev.category,
                difficulty=game_prev.difficulty,
                instructions=game_prev.instructions,
                rules=game_prev.rules,
                questions=game_prev.questions,
                invited_user_ids=invitees,
                min_players=2,
                idempotency_key=prop.idempotency_key,
            ),
            current_user=current_user,
            supabase=supabase,
        )
        res = AssistantExecuteResponse(
            proposal_id=proposal_id,
            experience_type="game",
            execution_status="executed",
            message=f"Game lobby '{created_game.title}' is ready!",
            created_id=created_game.id,
            navigation_target=f"/games/{created_game.id}",
        )
        prop.executed_result = res
        return res

    if isinstance(prop.payload, ActivityProposal):
        act_prev: ActivityProposal = prop.payload
        resolved_date = activity_date or act_prev.activity_date or date.today().isoformat()
        created_act = await create_family_activity(
            ActivityCreateRequest(
                family_id=prop.family_id,
                title=(title_override or act_prev.title).strip()[:120],
                description=act_prev.description,
                category=act_prev.category if act_prev.category in {"birthday", "dinner", "outing", "trip", "celebration", "meeting", "picnic", "general"} else "general",
                activity_date=resolved_date,
                start_time=act_prev.start_time,
                end_time=act_prev.end_time,
                location=act_prev.location,
                status="proposed",
                participant_ids=invited_user_ids if invited_user_ids is not None else act_prev.suggested_participant_ids,
                idempotency_key=prop.idempotency_key,
            ),
            current_user=current_user,
            supabase=supabase,
        )
        res = AssistantExecuteResponse(
            proposal_id=proposal_id,
            experience_type="activity",
            execution_status="executed",
            message=f"Activity '{created_act.title}' has been created!",
            created_id=created_act.id,
            navigation_target="/activities",
        )
        prop.executed_result = res
        return res

    if isinstance(prop.payload, TaskProposal):
        task_prev: TaskProposal = prop.payload
        created_task = await create_family_task(
            TaskCreateRequest(
                family_id=prop.family_id,
                title=(title_override or task_prev.title).strip()[:140],
                description=task_prev.description,
                assigned_to=task_prev.assigned_to_id,
                due_date=task_prev.due_date,
                priority=task_prev.priority if task_prev.priority in {"low", "medium", "high", "urgent"} else "medium",
                activity_id=task_prev.activity_id,
                idempotency_key=prop.idempotency_key,
            ),
            current_user=current_user,
            supabase=supabase,
        )
        res = AssistantExecuteResponse(
            proposal_id=proposal_id,
            experience_type="task",
            execution_status="executed",
            message=f"Task '{created_task.title}' has been saved!",
            created_id=created_task.id,
            navigation_target="/tasks",
        )
        prop.executed_result = res
        return res

    if isinstance(prop.payload, StoryProposal):
        story_prev: StoryProposal = prop.payload
        saved_story = save_story_proposal(
            supabase,
            family_id=prop.family_id,
            user_id=current_user.id,
            proposal=story_prev,
            idempotency_key=prop.idempotency_key,
        )
        res = AssistantExecuteResponse(
            proposal_id=proposal_id,
            experience_type="story",
            execution_status="executed",
            message=f"Story '{saved_story.title}' (Chapter {len(saved_story.chapters)}) saved!",
            created_id=saved_story.id,
            navigation_target="/assistant",
        )
        prop.executed_result = res
        return res

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Unsupported proposal type.",
    )
