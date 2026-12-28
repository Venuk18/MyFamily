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
    requested_category: str | None = None
    requested_language: str | None = None
    requested_age_group: str | None = None
    require_different_mechanic: bool = False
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


_WORD_NUMBERS = {
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
}


def _extract_rounds(text: str) -> int | None:
    m = re.search(r"\b(\d{1,2})\s*(?:questions|rounds)\b", text)
    if m:
        val = int(m.group(1))
        if 2 <= val <= 10:
            return val
    mw = re.search(
        r"\b(two|three|four|five|six|seven|eight|nine|ten)\s*(?:questions|rounds)\b",
        text,
    )
    if mw:
        return _WORD_NUMBERS[mw.group(1)]
    return None


def _extract_difficulty(text: str) -> Literal["easy", "medium", "challenging"] | None:
    if "easy" in text or "easier" in text or "simpler" in text:
        return "easy"
    if "medium" in text or "balanced" in text:
        return "medium"
    if "hard" in text or "harder" in text or "challenging" in text or "tougher" in text:
        return "challenging"
    return None


def _extract_game_category(text: str) -> str | None:
    mapping = [
        (("quick", "fast", "10 min", "15 min"), "quick_game"),
        (("party", "icebreaker", "bored", "laugh"), "party_game"),
        (("creative", "story", "imagine", "invent"), "creative_game"),
        (("word", "riddle", "memory", "puzzle", "mystery"), "word_memory_game"),
        (("strategy", "deduction", "predict", "bet"), "strategy_prediction_game"),
        (("team", "collaborate", "together"), "team_game"),
    ]
    for keywords, cat in mapping:
        if any(kw in text for kw in keywords):
            return cat
    return None


def _extract_language(text: str) -> str | None:
    for lang in (
        "telugu",
        "hindi",
        "tamil",
        "kannada",
        "malayalam",
        "marathi",
        "gujarati",
        "bengali",
        "punjabi",
        "odia",
        "english",
    ):
        if lang in text:
            return lang.capitalize()
    return None


def _extract_age_group(text: str) -> str | None:
    if any(k in text for k in ("grandparent", "senior", "elder")):
        return "multigenerational (grandparents & family)"
    if any(k in text for k in ("kid", "child", "children")):
        return "kids & family"
    if "teen" in text:
        return "teens & young adults"
    if "all ages" in text:
        return "all ages"
    return None


def _wants_different_proposal(text: str) -> bool:
    return any(
        p in text
        for p in (
            "another one",
            "another game",
            "something different",
            "something completely different",
            "different game",
            "different one",
            "try another",
            "next one",
            "new game",
        )
    )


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
    category_hint = _extract_game_category(lowered)
    language_hint = _extract_language(lowered)
    age_hint = _extract_age_group(lowered)
    wants_different = _wants_different_proposal(lowered)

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

    # Multi-turn modification of an existing proposal (e.g. "Make it 10 questions.", "Add a team round")
    if has_active_proposal and (
        rounds is not None
        or difficulty is not None
        or wants_different
        or language_hint is not None
        or age_hint is not None
        or intent_info.requested_group_size is not None
        or any(p in lowered for p in ("make it", "change it", "more interesting", "suitable for", "rule", "rules", "team round", "easier", "harder"))
    ):
        return ExperiencePlan(
            intent="followup",
            experience_type=intent_info.experience_type,
            action_mode="modify_proposal",
            confidence=0.9,
            requested_group_size=intent_info.requested_group_size,
            requested_rounds=rounds,
            requested_difficulty=difficulty,
            requested_category=category_hint,
            requested_language=language_hint,
            requested_age_group=age_hint,
            require_different_mechanic=wants_different,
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
            requested_category=category_hint,
            requested_language=language_hint,
            requested_age_group=age_hint,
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
