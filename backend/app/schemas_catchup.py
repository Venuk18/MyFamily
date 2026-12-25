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


class GroundedItem(BaseModel):
    text: str
    source_message_ids: list[str] = Field(default_factory=list)


class TopicTimelineItem(BaseModel):
    topic: str
    timeframe: str
    summary: str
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
    headline: str
    summary: str
    topics: list[TopicTimelineItem] = Field(default_factory=list)
    decisions: list[GroundedItem] = Field(default_factory=list)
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


class AssistantChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    family_name: str = Field(default="The Sharma Family", min_length=1, max_length=120)
    user_name: str = Field(default="Arjun Sharma", min_length=1, max_length=120)
    messages: list[CatchUpMessageInput] = Field(default_factory=list)


class AssistantChatResponse(BaseModel):
    reply: str
    source_message_ids: list[str] = Field(default_factory=list)
    model_used: str
