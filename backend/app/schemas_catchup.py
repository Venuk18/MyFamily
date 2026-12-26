from typing import Literal

from pydantic import BaseModel, Field

CatchUpMode = Literal["quick", "detailed", "important"]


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
    messages: list[CatchUpMessageInput] = Field(default_factory=list)


class CatchUpSummaryResponse(BaseModel):
    mode: CatchUpMode
    conversation_id: str
    conversation_title: str
    analyzed_message_count: int
    simulated_unread_count: int | None = None
    period_label: str = "Recent conversation"
    batches_processed: int = 1
    is_fallback: bool = False
    headline: str
    summary: str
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


class AssistantChatRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    question: str = Field(min_length=2, max_length=1000)
    history: list[AssistantHistoryTurn] = Field(default_factory=list, max_length=12)
    timezone: str | None = Field(default=None, max_length=80)


class AssistantChatResponse(BaseModel):
    family_id: str
    family_name: str
    question: str
    reply: str
    found_in_family_data: bool = True
    source_message_ids: list[str] = Field(default_factory=list)
    sources: list[AssistantSourceReference] = Field(default_factory=list)
    findings: list[AssistantFinding] = Field(default_factory=list)
    activity_proposal: ActivityProposal | None = None
    task_proposal: TaskProposal | None = None
    recommended_tasks: list[TaskProposal] = Field(default_factory=list)
    suggested_followups: list[str] = Field(default_factory=list)
    confidence_note: str | None = None
    model_used: str
