import difflib
import re
from dataclasses import dataclass

from app.schemas_catchup import AssistantHistoryTurn

VALID_INTENTS = {
    "catchup",
    "game",
    "activity",
    "storytelling",
    "task",
    "group_coordination",
    "followup",
    "general_conversation",
}

INTENT_TO_EXPERIENCE = {
    "catchup": "catchup",
    "game": "game",
    "activity": "activity",
    "storytelling": "story",
    "task": "task",
    "group_coordination": "coordination",
    "followup": "conversation",
    "general_conversation": "conversation",
}

_NUMBER_WORDS = {
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "twelve": 12,
}

_KEYWORD_VOCAB: dict[str, set[str]] = {
    "storytelling": {"story", "stories", "tale", "narrative", "chapter", "bedtime", "fiction"},
    "game": {"game", "games", "play", "trivia", "quiz", "who knows", "challenge", "lobby"},
    "activity": {"activity", "activities", "bored", "fun", "surprise", "outing", "dinner", "picnic", "trip", "weekend", "gathering", "celebrate", "birthday"},
    "catchup": {"yesterday", "catchup", "catch up", "missed", "summary", "summarize", "happened", "discuss", "discussed", "decisions", "decide", "plans", "latest"},
    "task": {"task", "tasks", "assign", "remind", "todo", "propose", "best task", "volunteer", "volunteered", "overdue", "groceries", "complete"},
    "group_coordination": {"organize", "coordinate", "schedule", "everyone", "who can", "rsvp", "accepted", "declined", "availability"},
}


@dataclass
class IntentClassification:
    intent: str
    confidence: float
    experience_type: str
    requested_group_size: int | None = None
    clarification_required: bool = False
    clarification_question: str | None = None
    needs_messages: bool = True
    needs_activities: bool = True
    needs_tasks: bool = True
    needs_games: bool = True


def _extract_group_size(text: str) -> int | None:
    digit_match = re.search(r"\b(\d{1,2})\s*(?:people|players|members|friends|of us|persons)\b", text)
    if digit_match:
        val = int(digit_match.group(1))
        if 1 <= val <= 50:
            return val
    for word, val in _NUMBER_WORDS.items():
        if re.search(rf"\b{word}\s+(?:people|players|members|friends|of us|persons)\b", text):
            return val
    return None


def _fuzzy_token_match(tokens: list[str], vocab: set[str]) -> bool:
    for tok in tokens:
        if len(tok) < 4:
            continue
        if tok in vocab:
            return True
        if difflib.get_close_matches(tok, vocab, n=1, cutoff=0.82):
            return True
    return False


def classify_intent(
    question: str,
    *,
    history: list[AssistantHistoryTurn] | None = None,
) -> IntentClassification:
    """
    Classify natural-language user intent, extract group size hints, and determine
    which authorized context slices are needed without extra LLM round-trips.
    """
    lowered = question.strip().lower()
    tokens = re.findall(r"[a-z]+", lowered)
    group_size = _extract_group_size(lowered)
    has_history = bool(history)

    # 1. Explicit follow-up references when prior turns exist
    followup_markers = (
        "make it more",
        "more interesting",
        "why this",
        "what else",
        "continue that",
        "continue our",
        "that story",
        "same for",
        "instead of",
        "change it",
    )
    if has_history and any(m in lowered for m in followup_markers):
        if "story" in lowered or _fuzzy_token_match(tokens, _KEYWORD_VOCAB["storytelling"]) or (
            "continue" in lowered and any("story" in h.question.lower() for h in history[-2:])
        ):
            return IntentClassification(
                intent="storytelling",
                confidence=0.9,
                experience_type="story",
                requested_group_size=group_size,
                needs_messages=True,
                needs_activities=False,
                needs_tasks=False,
                needs_games=False,
            )
        return IntentClassification(
            intent="followup",
            confidence=0.88,
            experience_type="conversation",
            requested_group_size=group_size,
        )

    # 2. Storytelling
    if "story" in lowered or "tell us a" in lowered or _fuzzy_token_match(tokens, _KEYWORD_VOCAB["storytelling"]):
        return IntentClassification(
            intent="storytelling",
            confidence=0.9,
            experience_type="story",
            requested_group_size=group_size,
            needs_messages=True,
            needs_activities=False,
            needs_tasks=False,
            needs_games=False,
        )

    # 3. Game intent
    if any(p in lowered for p in ("play ", "game", "trivia", "quiz", "who knows")) or _fuzzy_token_match(
        tokens, _KEYWORD_VOCAB["game"]
    ):
        return IntentClassification(
            intent="game",
            confidence=0.9,
            experience_type="game",
            requested_group_size=group_size,
            needs_messages=True,
            needs_activities=True,
            needs_tasks=False,
            needs_games=True,
        )

    # 4. Task intent
    if any(
        p in lowered
        for p in ("propose a best task", "best task", "create a task", "assign ", "volunteer", "overdue", "tasks")
    ) or _fuzzy_token_match(tokens, _KEYWORD_VOCAB["task"]):
        return IntentClassification(
            intent="task",
            confidence=0.88,
            experience_type="task",
            requested_group_size=group_size,
            needs_messages=True,
            needs_activities=True,
            needs_tasks=True,
            needs_games=False,
        )

    # 5. Catch-up intent
    if any(
        p in lowered
        for p in (
            "yesterday",
            "catch up",
            "catchup",
            "what happened",
            "what did we discuss",
            "what did we decide",
            "summarize",
            "latest family plans",
            "what did i miss",
        )
    ) or _fuzzy_token_match(tokens, _KEYWORD_VOCAB["catchup"]):
        return IntentClassification(
            intent="catchup",
            confidence=0.9,
            experience_type="catchup",
            requested_group_size=group_size,
            needs_messages=True,
            needs_activities=True,
            needs_tasks=True,
            needs_games=False,
        )

    # 6. Activity / boredom / group-size creation intent
    if any(
        p in lowered
        for p in (
            "bored",
            "something fun",
            "something together",
            "activity",
            "create something",
            "do together",
            "what can we do",
            "what should we do",
            "surprise our",
            "weekend",
        )
    ) or group_size is not None or _fuzzy_token_match(tokens, _KEYWORD_VOCAB["activity"]):
        return IntentClassification(
            intent="activity",
            confidence=0.86,
            experience_type="activity",
            requested_group_size=group_size,
            needs_messages=True,
            needs_activities=True,
            needs_tasks=False,
            needs_games=True,
        )

    # 7. Group coordination
    if _fuzzy_token_match(tokens, _KEYWORD_VOCAB["group_coordination"]):
        return IntentClassification(
            intent="group_coordination",
            confidence=0.82,
            experience_type="coordination",
            requested_group_size=group_size,
        )

    # 8. Very short/vague standalone filler prompt without clear question -> ask gentle clarification
    vague_fillers = {"hi", "hello", "hey", "help", "something", "anything", "hmm", "ok", "okay", "yo"}
    if not has_history and (len(tokens) == 1 or (len(tokens) <= 2 and all(t in vague_fillers for t in tokens))):
        return IntentClassification(
            intent="general_conversation",
            confidence=0.55,
            experience_type="conversation",
            requested_group_size=group_size,
            clarification_required=True,
            clarification_question="Would you like a quick catch-up, a group game, a bonding activity, or help organizing tasks?",
        )

    return IntentClassification(
        intent="general_conversation",
        confidence=0.72,
        experience_type="conversation",
        requested_group_size=group_size,
    )
