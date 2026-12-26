from datetime import date, time
from typing import Literal

from pydantic import BaseModel, Field, field_validator

TaskPriority = Literal["low", "medium", "high", "urgent"]
TaskStatus = Literal["pending", "in_progress", "completed", "cancelled"]


def _validate_opt_date(val: str | None) -> str | None:
    if val is None or not val.strip():
        return None
    cleaned = val.strip()
    try:
        date.fromisoformat(cleaned)
    except ValueError as exc:
        raise ValueError("due_date must be a valid YYYY-MM-DD date.") from exc
    return cleaned


def _validate_opt_time(val: str | None) -> str | None:
    if val is None or not val.strip():
        return None
    cleaned = val.strip()
    try:
        time.fromisoformat(cleaned)
    except ValueError as exc:
        raise ValueError("due_time must be in HH:MM or HH:MM:SS format.") from exc
    return cleaned[:5]


class LinkedActivitySummary(BaseModel):
    id: str
    title: str
    activity_date: str
    status: str


class TaskResponse(BaseModel):
    id: str
    family_id: str
    title: str
    description: str = ""
    created_by: str
    created_by_name: str
    assigned_to: str | None = None
    assigned_to_name: str | None = None
    activity_id: str | None = None
    linked_activity: LinkedActivitySummary | None = None
    due_date: str | None = None
    due_time: str | None = None
    priority: TaskPriority = "medium"
    status: TaskStatus = "pending"
    is_overdue: bool = False
    completed_at: str | None = None
    created_at: str | None = None
    updated_at: str | None = None


class TaskDashboardCounts(BaseModel):
    total: int
    pending: int
    in_progress: int
    completed: int
    overdue: int


class TaskListResponse(BaseModel):
    counts: TaskDashboardCounts
    items: list[TaskResponse]


class TaskCreateRequest(BaseModel):
    family_id: str = Field(min_length=1, max_length=120)
    title: str = Field(min_length=1, max_length=140)
    description: str = Field(default="", max_length=1000)
    assigned_to: str | None = None
    activity_id: str | None = None
    due_date: str | None = None
    due_time: str | None = None
    priority: TaskPriority = "medium"
    idempotency_key: str | None = Field(default=None, max_length=120)

    @field_validator("due_date")
    @classmethod
    def check_date(cls, v: str | None) -> str | None:
        return _validate_opt_date(v)

    @field_validator("due_time")
    @classmethod
    def check_time(cls, v: str | None) -> str | None:
        return _validate_opt_time(v)


class TaskUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=140)
    description: str | None = Field(default=None, max_length=1000)
    assigned_to: str | None = None
    activity_id: str | None = None
    due_date: str | None = None
    due_time: str | None = None
    priority: TaskPriority | None = None
    status: TaskStatus | None = None

    @field_validator("due_date")
    @classmethod
    def check_date(cls, v: str | None) -> str | None:
        return _validate_opt_date(v)

    @field_validator("due_time")
    @classmethod
    def check_time(cls, v: str | None) -> str | None:
        return _validate_opt_time(v)


class NotificationResponse(BaseModel):
    id: str
    family_id: str
    user_id: str
    task_id: str | None = None
    kind: str
    message: str
    is_read: bool = False
    created_at: str | None = None
