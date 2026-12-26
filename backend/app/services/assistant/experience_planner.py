import re
from dataclasses import dataclass
from typing import Literal

from app.schemas_catchup import AssistantHistoryTurn
from app.services.assistant.intent_classifier import IntentClassification

PlannerActionMode = Literal[
    "clarify",
    "execute_confirmed",
    "modify_proposal",
    "generate_game",
    "generate_story",
    "grounded_qa",
]


@dataclass
class ExperiencePlan:
    """Planning decision produced by the Experience Planner."""

    intent: str
    experience_type: str
    action_mode: PlannerActionMode
    confidence: float
    requested_group_size: int | None = None
    requested_rounds: int | None = None
    requested_difficulty: Literal["easy", "medium", "challenging"] | None = None
    clarification_required: bool = False
    clarification_question: str | None = None
    requires_confirmation: bool = False


_CONFIRM_PHRASES = {
    "yes",
    "yes please",
    "create it",
    "confirm",
    "confirm it",
    "do it",
    "go ahead",
    "set it up",
    "start it",
    "save it",
    "looks good",
}


def _extract_rounds(text: str) -> int | None:
    m = re.search(r"\b(\d{1,2})\s*(?:questions|rounds)\b", text)
    if m:
        val = int(m.group(1))
        if 2 <= val <= 10:
            return val
    return None


def _extract_difficulty(text: str) -> Literal["easy", "medium", "challenging"] | None:
    if "easy" in text:
        return "easy"
    if "medium" in text:
        return "medium"
    if "hard" in text or "challenging" in text:
        return "challenging"
    return None


def plan_experience(
    *,
    question: str,
    intent_info: IntentClassification,
    history: list[AssistantHistoryTurn] | None = None,
    has_active_proposal: bool = False,
) -> ExperiencePlan:
    """Determine the appropriate experience action mode without executing side effects."""
    lowered = question.strip().lower().rstrip(".!?")
    rounds = _extract_rounds(lowered)
    difficulty = _extract_difficulty(lowered)

    if intent_info.clarification_required and intent_info.clarification_question:
        return ExperiencePlan(
            intent=intent_info.intent,
            experience_type=intent_info.experience_type,
            action_mode="clarify",
            confidence=intent_info.confidence,
            requested_group_size=intent_info.requested_group_size,
            clarification_required=True,
            clarification_question=intent_info.clarification_question,
        )

    # Multi-turn confirmation of an existing server-side proposal
    if has_active_proposal and (lowered in _CONFIRM_PHRASES or lowered.startswith("yes, create")):
        return ExperiencePlan(
            intent=intent_info.intent,
            experience_type=intent_info.experience_type,
            action_mode="execute_confirmed",
            confidence=0.95,
            requested_group_size=intent_info.requested_group_size,
            requires_confirmation=False,
        )

    # Multi-turn modification of an existing proposal (e.g. "Make it 10 questions.")
    if has_active_proposal and (
        rounds is not None
        or difficulty is not None
        or any(p in lowered for p in ("make it", "change it", "more interesting"))
    ):
        return ExperiencePlan(
            intent="followup",
            experience_type=intent_info.experience_type,
            action_mode="modify_proposal",
            confidence=0.9,
            requested_group_size=intent_info.requested_group_size,
            requested_rounds=rounds,
            requested_difficulty=difficulty,
            requires_confirmation=True,
        )

    if intent_info.intent == "game":
        return ExperiencePlan(
            intent="game",
            experience_type="game",
            action_mode="generate_game",
            confidence=intent_info.confidence,
            requested_group_size=intent_info.requested_group_size,
            requested_rounds=rounds or 5,
            requested_difficulty=difficulty or "easy",
            requires_confirmation=True,
        )

    if intent_info.intent == "storytelling":
        return ExperiencePlan(
            intent="storytelling",
            experience_type="story",
            action_mode="generate_story",
            confidence=intent_info.confidence,
            requested_group_size=intent_info.requested_group_size,
            requires_confirmation=True,
        )

    return ExperiencePlan(
        intent=intent_info.intent,
        experience_type=intent_info.experience_type,
        action_mode="grounded_qa",
        confidence=intent_info.confidence,
        requested_group_size=intent_info.requested_group_size,
        requires_confirmation=intent_info.intent in ("activity", "task"),
    )
