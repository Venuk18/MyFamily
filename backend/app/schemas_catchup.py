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
    activity_date: str | None = None
    start_time: str | None = None
    end_time: str | None = None
    location: str | None = None
    suggested_participant_ids: list[str] = Field(default_factory=list)
    missing_fields: list[str] = Field(default_factory=list)
    ready_to_confirm: bool = False


class AssistantChatRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    question: str = Field(min_length=2, max_length=1000)


class AssistantChatResponse(BaseModel):
    family_id: str
    family_name: str
    question: str
    reply: str
    found_in_family_data: bool = True
    source_message_ids: list[str] = Field(default_factory=list)
    sources: list[AssistantSourceReference] = Field(default_factory=list)
    activity_proposal: ActivityProposal | None = None
    model_used: str
