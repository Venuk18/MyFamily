from datetime import date, time
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

ActivityCategory = Literal[
    "birthday",
    "dinner",
    "outing",
    "trip",
    "celebration",
    "meeting",
    "picnic",
    "general",
]
ActivityStatus = Literal["proposed", "confirmed", "cancelled", "completed"]
RsvpStatus = Literal["pending", "accepted", "maybe", "declined"]
ParticipationPolicy = Literal["open", "invite_only"]


class ActivityParticipantResponse(BaseModel):
    user_id: str
    full_name: str
    username: str | None = None
    avatar_url: str | None = None
    rsvp_status: RsvpStatus
    responded_at: str | None = None


class RelatedTaskSummary(BaseModel):
    id: str
    title: str
    status: str
    priority: str
    due_date: str | None = None


class ActivityResponse(BaseModel):
    id: str
    family_id: str
    title: str
    description: str = ""
    category: ActivityCategory = "general"
    activity_date: str
    start_time: str | None = None
    end_time: str | None = None
    location: str | None = None
    status: ActivityStatus = "proposed"
    participation_policy: ParticipationPolicy = "open"
    created_by: str
    created_at: str | None = None
    updated_at: str | None = None
    participants: list[ActivityParticipantResponse] = Field(default_factory=list)
    related_tasks: list[RelatedTaskSummary] = Field(default_factory=list)


def _validate_iso_date(val: str) -> str:
    try:
        date.fromisoformat(val.strip())
    except ValueError as exc:
        raise ValueError("activity_date must be a valid YYYY-MM-DD date.") from exc
    return val.strip()


def _validate_iso_time(val: str | None) -> str | None:
    if val is None or not val.strip():
        return None
    cleaned = val.strip()
    try:
        time.fromisoformat(cleaned)
    except ValueError as exc:
        raise ValueError("Time must be in HH:MM or HH:MM:SS format.") from exc
    return cleaned[:5]


class ActivityCreateRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=4000)
    category: ActivityCategory = "general"
    activity_date: str
    start_time: str | None = None
    end_time: str | None = None
    location: str | None = Field(default=None, max_length=200)
    status: Literal["proposed", "confirmed"] = "proposed"
    participation_policy: ParticipationPolicy = "open"
    participant_ids: list[str] = Field(default_factory=list)
    idempotency_key: str | None = Field(default=None, max_length=120)

    @field_validator("activity_date")
    @classmethod
    def check_date(cls, v: str) -> str:
        return _validate_iso_date(v)

    @field_validator("start_time", "end_time")
    @classmethod
    def check_time(cls, v: str | None) -> str | None:
        return _validate_iso_time(v)

    @model_validator(mode="after")
    def check_time_order(self) -> "ActivityCreateRequest":
        if self.start_time and self.end_time:
            if time.fromisoformat(self.end_time) < time.fromisoformat(self.start_time):
                raise ValueError("end_time cannot be earlier than start_time.")
        return self


class ActivityUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=4000)
    category: ActivityCategory | None = None
    activity_date: str | None = None
    start_time: str | None = None
    end_time: str | None = None
    location: str | None = Field(default=None, max_length=200)
    status: ActivityStatus | None = None
    participation_policy: ParticipationPolicy | None = None

    @field_validator("activity_date")
    @classmethod
    def check_date(cls, v: str | None) -> str | None:
        return _validate_iso_date(v) if v is not None else None

    @field_validator("start_time", "end_time")
    @classmethod
    def check_time(cls, v: str | None) -> str | None:
        return _validate_iso_time(v)


class InviteParticipantsRequest(BaseModel):
    participant_ids: list[str] = Field(min_length=1)


class RsvpUpdateRequest(BaseModel):
    rsvp_status: Literal["accepted", "maybe", "declined"]


class ActivityContributionCreateRequest(BaseModel):
    contribution_type: Literal["idea", "vote", "completion", "note"] = "idea"
    content: str = Field(min_length=1, max_length=1000)
    option_key: str | None = Field(default=None, max_length=100)


class ActivityContributionResponse(BaseModel):
    id: str
    activity_id: str
    user_id: str
    user_name: str
    contribution_type: str
    content: str
    option_key: str | None = None
    created_at: str


class ActivityPollCreateRequest(BaseModel):
    kind: Literal["date", "location"]
    question: str = Field(min_length=1, max_length=160)
    options: list[str] = Field(min_length=2, max_length=6)

    @model_validator(mode="after")
    def validate_options(self) -> "ActivityPollCreateRequest":
        self.question = self.question.strip()
        self.options = [option.strip() for option in self.options]
        if not self.question or any(not option or len(option) > 120 for option in self.options):
            raise ValueError("Enter a question and non-empty options of at most 120 characters.")
        if len({option.casefold() for option in self.options}) != len(self.options):
            raise ValueError("Poll options must be distinct.")
        if self.kind == "date":
            for option in self.options:
                _validate_iso_date(option)
        return self


class ActivityPollVoteRequest(BaseModel):
    option_index: int = Field(ge=0, le=5)


class ActivityPollResponse(BaseModel):
    id: str
    kind: Literal["date", "location"]
    question: str
    options: list[str]
    counts: list[int]
    my_vote: int | None = None
