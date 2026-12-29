from typing import Literal

from pydantic import BaseModel, Field

from app.schemas_games import GeneratedGamePreview

CatchUpMode = Literal["quick", "detailed", "important"]
CatchUpPeriod = Literal["today", "yesterday", "last_7_days", "since_last_visit", "all_recent"]


class CatchUpMessageInput(BaseModel):
    id: str = Field(min_length=1, max_length=120)
    sender_id: str = Field(min_length=1, max_length=120)
    sender_name: str = Field(min_length=1, max_length=120)
    sender_relation: str | None = Field(default=None, max_length=60)
    timestamp: str = Field(min_length=1, max_length=120)
    text: str = Field(default="", max_length=4000)
    attachment_summary: str | None = Field(default=None, max_length=1000)
    is_unread: bool = False


class GroundedItem(BaseModel):
    text: str
    source_message_ids: list[str] = Field(default_factory=list)


class TopicTimelineItem(BaseModel):
    topic: str
    timeframe: str
    summary: str
    source_message_ids: list[str] = Field(default_factory=list)


class AttributedStatement(BaseModel):
    speaker: str
    statement: str
    source_message_ids: list[str] = Field(default_factory=list)


class CatchUpSummaryRequest(BaseModel):
    conversation_id: str = Field(min_length=1, max_length=120)
    conversation_title: str = Field(min_length=1, max_length=120)
    mode: CatchUpMode = "quick"
    user_name: str = Field(default="Arjun Sharma", min_length=1, max_length=120)
    days_away: int = Field(default=3, ge=0, le=365)
    simulated_unread_count: int | None = Field(default=None, ge=0)
    output_language: str = Field(default="en-IN", max_length=20)
    messages: list[CatchUpMessageInput] = Field(default_factory=list)


class KeyHighlightItem(BaseModel):
    title: str
    summary: str
    participants: list[str] = Field(default_factory=list)
    date_or_time: str | None = None
    source_message_ids: list[str] = Field(default_factory=list)


class DecisionStructuredItem(BaseModel):
    text: str
    status: Literal["confirmed", "suggestion"] = "confirmed"
    source_message_ids: list[str] = Field(default_factory=list)


class ActionItemStructured(BaseModel):
    task: str
    assigned_to: str | None = None
    due_date: str | None = None
    source_message_ids: list[str] = Field(default_factory=list)


class UpcomingPlanItem(BaseModel):
    title: str
    date_or_time: str | None = None
    location: str | None = None
    source_message_ids: list[str] = Field(default_factory=list)


class FamilyMomentItem(BaseModel):
    text: str
    participants: list[str] = Field(default_factory=list)
    source_message_ids: list[str] = Field(default_factory=list)


class CatchUpSummaryResponse(BaseModel):
    mode: CatchUpMode
    conversation_id: str
    conversation_title: str
    analyzed_message_count: int
    unread_message_count: int = 0
    read_message_count: int = 0
    period_used: str = "all_recent"
    is_all_caught_up: bool = False
    empty_history: bool = False
    cached: bool = False
    simulated_unread_count: int | None = None
    period_label: str = "Recent conversation"
    batches_processed: int = 1
    is_fallback: bool = False
    headline: str
    summary: str
    key_highlights: list[KeyHighlightItem] = Field(default_factory=list)
    structured_decisions: list[DecisionStructuredItem] = Field(default_factory=list)
    action_items: list[ActionItemStructured] = Field(default_factory=list)
    upcoming_plans: list[UpcomingPlanItem] = Field(default_factory=list)
    family_moments: list[FamilyMomentItem] = Field(default_factory=list)
    topics: list[TopicTimelineItem] = Field(default_factory=list)
    family_updates: list[GroundedItem] = Field(default_factory=list)
    decisions: list[GroundedItem] = Field(default_factory=list)
    pending_matters: list[GroundedItem] = Field(default_factory=list)
    important_dates: list[GroundedItem] = Field(default_factory=list)
    who_said_what: list[AttributedStatement] = Field(default_factory=list)
    missed_highlights: list[GroundedItem] = Field(default_factory=list)
    suggested_followups: list[str] = Field(default_factory=list)
    upcoming_events: list[GroundedItem] = Field(default_factory=list)
    announcements: list[GroundedItem] = Field(default_factory=list)
    tasks_for_user: list[GroundedItem] = Field(default_factory=list)
    questions_for_user: list[GroundedItem] = Field(default_factory=list)
    model_used: str


class CatchUpAskRequest(BaseModel):
    conversation_id: str = Field(min_length=1, max_length=120)
    conversation_title: str = Field(min_length=1, max_length=120)
    question: str = Field(min_length=2, max_length=600)
    user_name: str = Field(default="Arjun Sharma", min_length=1, max_length=120)
    output_language: str = Field(default="en-IN", max_length=20)
    messages: list[CatchUpMessageInput] = Field(default_factory=list)


class CatchUpAskResponse(BaseModel):
    question: str
    answer: str
    found_in_messages: bool
    source_message_ids: list[str] = Field(default_factory=list)
    model_used: str


class AssistantSourceReference(BaseModel):
    message_id: str
    conversation_id: str
    conversation_title: str
    sender_name: str
    timestamp: str
    snippet: str


class ActivityProposal(BaseModel):
    title: str
    description: str = ""
    category: str = "general"
    activity_type: str = "general"
    target_group_type: str = "family"
    duration_minutes: int | None = None
    materials: list[str] = Field(default_factory=list)
    participant_count: int | None = None
    difficulty: str = "easy"
    instructions: list[str] = Field(default_factory=list)
    rules: list[str] = Field(default_factory=list)
    participation_mode: str = "in_person"
    reason: str | None = None
    source_message_ids: list[str] = Field(default_factory=list)
    activity_date: str | None = None
    start_time: str | None = None
    end_time: str | None = None
    location: str | None = None
    suggested_participant_ids: list[str] = Field(default_factory=list)
    missing_fields: list[str] = Field(default_factory=list)
    ready_to_confirm: bool = False


class TaskProposal(BaseModel):
    action: Literal["create", "update"] = "create"
    task_id: str | None = None
    title: str
    description: str = ""
    assigned_to_id: str | None = None
    assigned_to_name: str | None = None
    due_date: str | None = None
    priority: str = "medium"
    status: str | None = None
    activity_id: str | None = None
    reason: str | None = None
    workflow_steps: list[str] = Field(default_factory=list)
    source_message_ids: list[str] = Field(default_factory=list)
    missing_fields: list[str] = Field(default_factory=list)
    ready_to_confirm: bool = False


class AssistantFinding(BaseModel):
    kind: Literal["decision", "suggestion", "commitment", "unresolved", "deadline", "recommendation"]
    text: str
    source_message_ids: list[str] = Field(default_factory=list)


class AssistantHistoryTurn(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    reply: str = Field(min_length=1, max_length=4000)


class StoryProposal(BaseModel):
    action: Literal["create", "continue"] = "create"
    story_id: str | None = None
    title: str
    premise: str = ""
    genre: str = "adventure"
    tone: str = "warm"
    chapter_number: int = 1
    content: str
    twist_prompt: str | None = None
    is_fictional: bool = True
    ready_to_confirm: bool = True


class StoryChapterResponse(BaseModel):
    id: str
    chapter_number: int
    author_user_id: str | None = None
    author_name: str = "AI Storyteller"
    is_ai_generated: bool = True
    content: str
    twist_prompt: str | None = None
    created_at: str | None = None


class StoryResponse(BaseModel):
    id: str
    family_id: str
    title: str
    premise: str
    genre: str
    tone: str
    status: str
    created_by: str
    created_at: str | None = None
    chapters: list[StoryChapterResponse] = Field(default_factory=list)


class StoryContributeRequest(BaseModel):
    content: str = Field(min_length=3, max_length=3000)
    twist_prompt: str | None = Field(default=None, max_length=240)
    generate_ai_continuation: bool = False


class AssistantExecuteRequest(BaseModel):
    proposal_id: str = Field(min_length=1, max_length=120)
    invited_user_ids: list[str] | None = None
    activity_date: str | None = None
    title: str | None = Field(default=None, max_length=140)


class AssistantExecuteResponse(BaseModel):
    proposal_id: str
    experience_type: str
    execution_status: str
    message: str
    created_id: str
    navigation_target: str


class AssistantChatRequest(BaseModel):
    family_id: str | None = Field(default=None, max_length=120)
    question: str = Field(min_length=2, max_length=1000)
    history: list[AssistantHistoryTurn] = Field(default_factory=list, max_length=12)
    timezone: str | None = Field(default=None, max_length=80)
    proposal_id: str | None = Field(default=None, max_length=120)
    output_language: str | None = Field(default=None, max_length=20)


class FamilyMessageDraftRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    instruction: str = Field(min_length=2, max_length=1000)


class FamilyMessageDraftResponse(BaseModel):
    recipient_id: str | None = None
    content: str = Field(default="", max_length=4000)
    clarification: str | None = None


class ExperiencePreferencesResponse(BaseModel):
    user_id: str
    family_id: str
    preferred_language: str = "en-IN"
    interests: list[str] = Field(default_factory=list)
    favorite_games: list[str] = Field(default_factory=list)
    favorite_activities: list[str] = Field(default_factory=list)
    preferred_categories: list[str] = Field(default_factory=list)
    communication_style: Literal["warm", "playful", "concise"] = "warm"
    storytelling_preferences: list[str] = Field(default_factory=list)
    preferred_duration_minutes: int = 20
    participation_mode: Literal["in_person", "remote", "hybrid"] = "hybrid"
    proactive_enabled: bool = False
    suggestion_frequency: Literal["low", "balanced", "frequent"] = "balanced"
    quiet_hours_start: str | None = None
    quiet_hours_end: str | None = None
    notification_opt_in: bool = True
    cooldown_hours: int = 24
    timezone: str = "UTC"
    proactive_paused_until: str | None = None
    max_daily_proactive: int = 1
    max_weekly_proactive: int = 4


class ExperiencePreferencesUpdateRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    preferred_language: str | None = Field(default=None, max_length=20)
    interests: list[str] | None = Field(default=None, max_length=20)
    favorite_games: list[str] | None = Field(default=None, max_length=20)
    favorite_activities: list[str] | None = Field(default=None, max_length=20)
    preferred_categories: list[str] | None = Field(default=None, max_length=15)
    communication_style: Literal["warm", "playful", "concise"] | None = None
    storytelling_preferences: list[str] | None = Field(default=None, max_length=15)
    preferred_duration_minutes: int | None = Field(default=None, ge=5, le=240)
    participation_mode: Literal["in_person", "remote", "hybrid"] | None = None
    proactive_enabled: bool | None = None
    suggestion_frequency: Literal["low", "balanced", "frequent"] | None = None
    quiet_hours_start: str | None = Field(default=None, max_length=5)
    quiet_hours_end: str | None = Field(default=None, max_length=5)
    notification_opt_in: bool | None = None
    cooldown_hours: int | None = Field(default=None, ge=1, le=168)
    timezone: str | None = Field(default=None, max_length=80)
    proactive_paused_until: str | None = Field(default=None, max_length=80)
    max_daily_proactive: int | None = Field(default=None, ge=1, le=10)
    max_weekly_proactive: int | None = Field(default=None, ge=1, le=30)


class ProactiveSuggestionItem(BaseModel):
    suggestion_key: str
    trigger_type: str = "general"
    priority: int = 50
    experience_type: Literal["activity", "game", "story", "catchup"]
    title: str
    message: str
    rationale: str
    suggested_prompt: str
    is_fictional: bool = False


class ProactiveSuggestionResponse(BaseModel):
    family_id: str
    suggestion: ProactiveSuggestionItem | None = None
    suppressed_reason: str | None = None


class ProactiveFeedbackRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    suggestion_key: str = Field(min_length=1, max_length=160)
    experience_type: Literal["activity", "game", "story", "catchup"]
    trigger_type: str | None = Field(default=None, max_length=60)
    title: str = Field(min_length=1, max_length=160)
    rationale: str = Field(default="", max_length=400)
    action: Literal["accepted", "dismissed", "snoozed"]
    snooze_hours: int = Field(default=24, ge=1, le=168)
    feedback_rating: Literal["useful", "not_useful"] | None = None


class AssistantConversationSummary(BaseModel):
    id: str
    family_id: str
    family_name: str
    status: Literal["active", "paused", "archived"] = "active"
    unread_count: int = 0
    active_proposal_id: str | None = None
    active_trigger_type: str | None = None
    last_message_preview: str | None = None
    last_message_at: str | None = None
    last_read_at: str | None = None


class AssistantDirectMessageResponse(BaseModel):
    id: str
    conversation_id: str
    family_id: str
    sender_type: Literal["assistant", "user"]
    sender_name: str
    content: str
    trigger_type: str | None = None
    suggestion_key: str | None = None
    experience_type: str | None = None
    proposal_id: str | None = None
    action_target: str | None = None
    metadata_json: dict | None = None
    delivery_status: Literal["scheduled", "delivered", "read", "dismissed", "replied"] = "delivered"
    read_at: str | None = None
    created_at: str


class AssistantDirectReplyRequest(BaseModel):
    content: str = Field(min_length=1, max_length=1000)
    timezone: str | None = Field(default=None, max_length=80)


class AssistantDirectReplyResponse(BaseModel):
    conversation: AssistantConversationSummary
    user_message: AssistantDirectMessageResponse
    assistant_message: AssistantDirectMessageResponse
    proposal_id: str | None = None
    navigation_target: str | None = None
    execution_status: str | None = None


class ProactivePauseRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    paused: bool = True
    pause_hours: int | None = Field(default=None, ge=1, le=720)


class ProactiveSchedulerRunResponse(BaseModel):
    job_key: str
    worker_id: str
    status: Literal["completed", "skipped_duplicate", "failed"]
    evaluated_count: int = 0
    delivered_count: int = 0
    skipped_count: int = 0
    error_message: str | None = None


class ProactiveSchedulerHealthResponse(BaseModel):
    enabled: bool
    recent_runs: list[dict] = Field(default_factory=list)


class ShareExperienceRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    content: str = Field(min_length=1, max_length=2000)
    conversation_id: str | None = Field(default=None, max_length=120)
    confirmed: bool = True


class ShareExperienceResponse(BaseModel):
    shared: bool
    conversation_id: str
    message_id: str
    conversation_title: str


class ProactiveHomeBriefResponse(BaseModel):
    family_id: str | None = None
    family_name: str | None = None
    total_unread_messages: int = 0
    upcoming_activity_title: str | None = None
    upcoming_activity_date: str | None = None
    proactive_suggestion: ProactiveSuggestionItem | None = None
    headline: str
    primary_action: Literal["catchup", "messages", "game", "activity", "assistant"] = "assistant"
    dismiss_key: str
    suppressed_reason: str | None = None


class BondingInsightsResponse(BaseModel):
    family_id: str
    consent_enabled: bool
    activities_joined: int = 0
    games_played: int = 0
    stories_contributed: int = 0
    suggestions_accepted: int = 0
    suggestions_dismissed: int = 0
    encouragement_note: str


class AssistantChatResponse(BaseModel):
    family_id: str = ""
    family_name: str = "MyFamily Companion"
    question: str
    reply: str
    found_in_family_data: bool = True
    source_message_ids: list[str] = Field(default_factory=list)
    sources: list[AssistantSourceReference] = Field(default_factory=list)
    findings: list[AssistantFinding] = Field(default_factory=list)
    proposal_id: str | None = None
    game_proposal: GeneratedGamePreview | None = None
    activity_proposal: ActivityProposal | None = None
    story_proposal: StoryProposal | None = None
    task_proposal: TaskProposal | None = None
    recommended_tasks: list[TaskProposal] = Field(default_factory=list)
    suggested_followups: list[str] = Field(default_factory=list)
    confidence_note: str | None = None
    intent: str | None = None
    intent_confidence: float | None = None
    clarification_required: bool = False
    clarification_question: str | None = None
    audience_selection_required: bool = False
    audience_options: list[dict] = Field(default_factory=list)
    experience_type: str | None = None
    available_actions: list[str] = Field(default_factory=list)
    execution_status: str | None = None
    navigation_target: str | None = None
    proactive_suggestion: ProactiveSuggestionItem | None = None
    model_used: str
