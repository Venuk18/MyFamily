import json
import logging
import time
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException, status
from postgrest.exceptions import APIError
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
_logger = logging.getLogger(__name__)


def reset_proposal_store() -> None:
    """Clear in-memory proposal store (intended for tests)."""
    _proposal_store.clear()


def _prune_expired() -> None:
    now = time.monotonic()
    expired = [pid for pid, p in _proposal_store.items() if now - p.created_at > PROPOSAL_TTL_SECONDS]
    for pid in expired:
        _proposal_store.pop(pid, None)


def _serialize_payload(payload: Any) -> dict[str, Any]:
    if hasattr(payload, "model_dump"):
        return payload.model_dump()
    if isinstance(payload, dict):
        return payload
    return {}


def _deserialize_payload(experience_type: str, raw: Any) -> Any:
    data = raw if isinstance(raw, dict) else json.loads(raw or "{}")
    if experience_type == "game":
        return GeneratedGamePreview.model_validate(data)
    if experience_type == "activity":
        return ActivityProposal.model_validate(data)
    if experience_type == "task":
        return TaskProposal.model_validate(data)
    if experience_type == "story":
        return StoryProposal.model_validate(data)
    return data


def store_proposal(
    *,
    user_id: str,
    family_id: str,
    experience_type: str,
    payload: Any,
    supabase: Client | None = None,
) -> str:
    _prune_expired()
    pid = str(uuid.uuid4())
    prop = StoredProposal(
        proposal_id=pid,
        user_id=user_id,
        family_id=family_id,
        experience_type=experience_type,
        payload=payload,
    )
    _proposal_store[pid] = prop

    if supabase is not None:
        expires_at = (datetime.now(timezone.utc) + timedelta(seconds=PROPOSAL_TTL_SECONDS)).isoformat()
        try:
            supabase.table("assistant_proposals").insert(
                {
                    "id": pid,
                    "user_id": user_id,
                    "family_id": family_id,
                    "experience_type": experience_type,
                    "payload_json": _serialize_payload(payload),
                    "idempotency_key": prop.idempotency_key,
                    "status": "pending",
                    "expires_at": expires_at,
                }
            ).execute()
        except APIError as exc:
            _logger.debug("assistant_proposals persistence fallback to memory: %s", getattr(exc, "message", exc))

    return pid


def get_authorized_proposal(
    *,
    proposal_id: str,
    user_id: str,
    family_id: str | None = None,
    supabase: Client | None = None,
) -> StoredProposal:
    _prune_expired()
    prop = _proposal_store.get(proposal_id)

    if prop is None and supabase is not None:
        try:
            res = (
                supabase.table("assistant_proposals")
                .select("*")
                .eq("id", proposal_id)
                .limit(1)
                .execute()
            )
            if res.data:
                row = res.data[0]
                expires_raw = row.get("expires_at")
                if expires_raw:
                    try:
                        exp_dt = datetime.fromisoformat(str(expires_raw).replace("Z", "+00:00"))
                        if exp_dt < datetime.now(timezone.utc) and row.get("status") != "executed":
                            raise HTTPException(
                                status_code=status.HTTP_404_NOT_FOUND,
                                detail="Proposal not found or expired. Please generate a fresh proposal.",
                            )
                    except ValueError:
                        pass
                executed_res = None
                if row.get("executed_result_json"):
                    executed_res = AssistantExecuteResponse.model_validate(row["executed_result_json"])
                prop = StoredProposal(
                    proposal_id=row["id"],
                    user_id=row["user_id"],
                    family_id=row["family_id"],
                    experience_type=row["experience_type"],
                    payload=_deserialize_payload(row["experience_type"], row.get("payload_json")),
                    idempotency_key=row.get("idempotency_key") or f"prop-{row['id']}",
                    executed_result=executed_res,
                )
                _proposal_store[proposal_id] = prop
        except HTTPException:
            raise
        except APIError as exc:
            _logger.debug("assistant_proposals lookup fallback: %s", getattr(exc, "message", exc))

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


def _mark_proposal_executed(
    supabase: Client | None,
    prop: StoredProposal,
    result: AssistantExecuteResponse,
) -> None:
    prop.executed_result = result
    if supabase is None:
        return
    try:
        supabase.table("assistant_proposals").update(
            {
                "status": "executed",
                "executed_result_json": result.model_dump(),
                "executed_at": datetime.now(timezone.utc).isoformat(),
            }
        ).eq("id", prop.proposal_id).execute()
    except APIError as exc:
        _logger.debug("assistant_proposals update fallback: %s", getattr(exc, "message", exc))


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
    prop = get_authorized_proposal(
        proposal_id=proposal_id,
        user_id=current_user.id,
        supabase=supabase,
    )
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
                game_type=game_prev.game_type,
                difficulty=game_prev.difficulty,
                estimated_duration_minutes=game_prev.estimated_duration_minutes,
                max_participants=game_prev.max_participants,
                participation_modes=game_prev.participation_modes,
                objective=game_prev.objective,
                winning_conditions=game_prev.winning_conditions,
                scoring_model=game_prev.scoring_model,
                materials=game_prev.materials,
                host_personality=game_prev.host_personality,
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
        _mark_proposal_executed(supabase, prop, res)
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
        _mark_proposal_executed(supabase, prop, res)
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
        _mark_proposal_executed(supabase, prop, res)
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
        _mark_proposal_executed(supabase, prop, res)
        return res

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Unsupported proposal type.",
    )
