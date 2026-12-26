import logging
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from postgrest.exceptions import APIError
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.schemas_tasks import (
    LinkedActivitySummary,
    NotificationResponse,
    TaskCreateRequest,
    TaskDashboardCounts,
    TaskListResponse,
    TaskPriority,
    TaskResponse,
    TaskStatus,
    TaskUpdateRequest,
)
from app.supabase_client import get_supabase_admin

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/tasks", tags=["tasks"])


def _handle_task_db_error(exc: APIError) -> None:
    code = getattr(exc, "code", None)
    message = getattr(exc, "message", str(exc))
    logger.error("Supabase tasks error (code=%s): %s", code, message)
    if code in ("PGRST204", "PGRST205", "42P01", "42703"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Tasks tables are not initialized. Run migration 007_family_tasks_and_notifications.sql in Supabase SQL Editor.",
        ) from exc
    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"Database query failed: {message}",
    ) from exc


def _require_family_member(supabase: Client, family_id: str, user_id: str) -> dict:
    res = (
        supabase.table("family_members")
        .select("role")
        .eq("family_id", family_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this family's tasks.",
        )
    return res.data[0]


def _is_overdue(row: dict, today_iso: str) -> bool:
    due = row.get("due_date")
    if not due:
        return False
    if row.get("status") in ("completed", "cancelled"):
        return False
    return str(due) < today_iso


def _create_notification(
    supabase: Client,
    *,
    family_id: str,
    user_id: str | None,
    task_id: str,
    kind: str,
    message: str,
) -> None:
    if not user_id:
        return
    try:
        supabase.table("family_notifications").insert(
            {
                "family_id": family_id,
                "user_id": user_id,
                "task_id": task_id,
                "kind": kind,
                "message": message,
                "is_read": False,
            }
        ).execute()
    except APIError:
        # Do not fail task operation if notifications table is unavailable
        pass


def _hydrate_tasks(supabase: Client, rows: list[dict]) -> list[TaskResponse]:
    if not rows:
        return []

    today_iso = date.today().isoformat()
    user_ids = list(
        {
            uid
            for row in rows
            for uid in (row.get("created_by"), row.get("assigned_to"))
            if uid
        }
    )
    names_by_id: dict[str, str] = {}
    if user_ids:
        prof_res = (
            supabase.table("profiles")
            .select("id, full_name")
            .in_("id", user_ids)
            .execute()
        )
        names_by_id = {p["id"]: (p.get("full_name") or "Family Member") for p in (prof_res.data or [])}

    activity_ids = list({row["activity_id"] for row in rows if row.get("activity_id")})
    activities_by_id: dict[str, LinkedActivitySummary] = {}
    if activity_ids:
        try:
            act_res = (
                supabase.table("family_activities")
                .select("id, title, activity_date, status")
                .in_("id", activity_ids)
                .execute()
            )
            for a in act_res.data or []:
                activities_by_id[a["id"]] = LinkedActivitySummary(
                    id=a["id"],
                    title=a["title"],
                    activity_date=str(a["activity_date"]),
                    status=a.get("status") or "proposed",
                )
        except APIError:
            pass

    return [
        TaskResponse(
            id=row["id"],
            family_id=row["family_id"],
            title=row["title"],
            description=row.get("description") or "",
            created_by=row["created_by"],
            created_by_name=names_by_id.get(row["created_by"], "Family Member"),
            assigned_to=row.get("assigned_to"),
            assigned_to_name=names_by_id.get(row["assigned_to"]) if row.get("assigned_to") else None,
            activity_id=row.get("activity_id"),
            linked_activity=activities_by_id.get(row["activity_id"]) if row.get("activity_id") else None,
            due_date=str(row["due_date"]) if row.get("due_date") else None,
            due_time=row.get("due_time"),
            priority=row.get("priority") or "medium",
            status=row.get("status") or "pending",
            is_overdue=_is_overdue(row, today_iso),
            completed_at=row.get("completed_at"),
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )
        for row in rows
    ]


def _load_task_and_require_member(
    supabase: Client, task_id: str, user_id: str
) -> tuple[dict, dict]:
    try:
        res = supabase.table("family_tasks").select("*").eq("id", task_id).limit(1).execute()
    except APIError as exc:
        _handle_task_db_error(exc)
    if not res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    task = res.data[0]
    membership = _require_family_member(supabase, task["family_id"], user_id)
    return task, membership


def _validate_assignee_and_activity(
    supabase: Client,
    family_id: str,
    assigned_to: str | None,
    activity_id: str | None,
) -> None:
    if assigned_to:
        m_res = (
            supabase.table("family_members")
            .select("user_id")
            .eq("family_id", family_id)
            .eq("user_id", assigned_to)
            .limit(1)
            .execute()
        )
        if not m_res.data:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Assigned member must belong to the same family.",
            )

    if activity_id:
        try:
            a_res = (
                supabase.table("family_activities")
                .select("id, family_id")
                .eq("id", activity_id)
                .limit(1)
                .execute()
            )
        except APIError as exc:
            _handle_task_db_error(exc)
        if not a_res.data or a_res.data[0]["family_id"] != family_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Linked activity must belong to the same family.",
            )


@router.get("/notifications/me", response_model=list[NotificationResponse])
async def list_my_notifications(
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[NotificationResponse]:
    """List in-app notifications belonging strictly to the authenticated user."""
    try:
        res = (
            supabase.table("family_notifications")
            .select("*")
            .eq("user_id", current_user.id)
            .order("created_at", desc=True)
            .limit(30)
            .execute()
        )
        return [NotificationResponse(**row) for row in (res.data or [])]
    except APIError as exc:
        if getattr(exc, "code", None) in ("PGRST205", "42P01"):
            return []
        _handle_task_db_error(exc)


@router.post("/notifications/{notification_id}/read")
async def mark_notification_read(
    notification_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict:
    """Mark one of the authenticated user's notifications as read."""
    try:
        res = (
            supabase.table("family_notifications")
            .update({"is_read": True})
            .eq("id", notification_id)
            .eq("user_id", current_user.id)
            .execute()
        )
        if not res.data:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
        return {"status": "ok"}
    except APIError as exc:
        _handle_task_db_error(exc)


@router.get("", response_model=TaskListResponse)
async def list_family_tasks(
    family_id: str = Query(min_length=1, max_length=120),
    view: Literal["all", "mine", "assigned_by_me", "completed", "overdue"] = Query(default="all"),
    status_filter: TaskStatus | None = Query(default=None, alias="status"),
    priority: TaskPriority | None = Query(default=None),
    assigned_to: str | None = Query(default=None),
    due_date: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> TaskListResponse:
    """List tasks for an authorized family with dashboard counts, filtering, search, and pagination."""
    _require_family_member(supabase, family_id, current_user.id)
    try:
        res = (
            supabase.table("family_tasks")
            .select("*")
            .eq("family_id", family_id)
            .order("created_at", desc=True)
            .execute()
        )
    except APIError as exc:
        _handle_task_db_error(exc)

    all_rows = res.data or []
    today_iso = date.today().isoformat()

    counts = TaskDashboardCounts(
        total=len(all_rows),
        pending=sum(1 for r in all_rows if r.get("status") == "pending"),
        in_progress=sum(1 for r in all_rows if r.get("status") == "in_progress"),
        completed=sum(1 for r in all_rows if r.get("status") == "completed"),
        overdue=sum(1 for r in all_rows if _is_overdue(r, today_iso)),
    )

    filtered: list[dict] = []
    search_q = (q or "").strip().lower()
    for row in all_rows:
        if view == "mine" and row.get("assigned_to") != current_user.id:
            continue
        if view == "assigned_by_me" and row.get("created_by") != current_user.id:
            continue
        if view == "completed" and row.get("status") != "completed":
            continue
        if view == "overdue" and not _is_overdue(row, today_iso):
            continue
        if status_filter and row.get("status") != status_filter:
            continue
        if priority and row.get("priority") != priority:
            continue
        if assigned_to and row.get("assigned_to") != assigned_to:
            continue
        if due_date and str(row.get("due_date") or "") != due_date:
            continue
        if search_q and search_q not in (row.get("title") or "").lower():
            continue
        filtered.append(row)

    paged = filtered[offset : offset + limit]
    return TaskListResponse(counts=counts, items=_hydrate_tasks(supabase, paged))


@router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
async def create_family_task(
    payload: TaskCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> TaskResponse:
    """Create a family task and notify the assigned member if applicable."""
    _require_family_member(supabase, payload.family_id, current_user.id)

    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Task title cannot be empty.")

    try:
        if payload.idempotency_key:
            existing = (
                supabase.table("family_tasks")
                .select("*")
                .eq("family_id", payload.family_id)
                .eq("idempotency_key", payload.idempotency_key)
                .limit(1)
                .execute()
            )
            if existing.data:
                return _hydrate_tasks(supabase, existing.data)[0]

        _validate_assignee_and_activity(
            supabase,
            payload.family_id,
            payload.assigned_to,
            payload.activity_id,
        )

        insert_data: dict[str, object] = {
            "family_id": payload.family_id,
            "title": title,
            "description": payload.description.strip(),
            "created_by": current_user.id,
            "assigned_to": payload.assigned_to,
            "activity_id": payload.activity_id,
            "due_date": payload.due_date,
            "due_time": payload.due_time,
            "priority": payload.priority,
            "status": "pending",
        }
        if payload.idempotency_key:
            insert_data["idempotency_key"] = payload.idempotency_key

        created = supabase.table("family_tasks").insert(insert_data).execute()
        task = created.data[0]

        if payload.assigned_to and payload.assigned_to != current_user.id:
            _create_notification(
                supabase,
                family_id=payload.family_id,
                user_id=payload.assigned_to,
                task_id=task["id"],
                kind="task_assigned",
                message=f"{current_user.full_name or 'A family member'} assigned you: {title}",
            )

        return _hydrate_tasks(supabase, [task])[0]
    except APIError as exc:
        _handle_task_db_error(exc)


@router.get("/{task_id}", response_model=TaskResponse)
async def get_family_task(
    task_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> TaskResponse:
    """Fetch a single task if the user belongs to its family."""
    task, _ = _load_task_and_require_member(supabase, task_id, current_user.id)
    return _hydrate_tasks(supabase, [task])[0]


@router.patch("/{task_id}", response_model=TaskResponse)
async def update_family_task(
    task_id: str,
    payload: TaskUpdateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> TaskResponse:
    """Update a task (creator, assignee, or family owner/admin only)."""
    task, membership = _load_task_and_require_member(supabase, task_id, current_user.id)
    is_privileged = (
        task["created_by"] == current_user.id
        or task.get("assigned_to") == current_user.id
        or membership.get("role") in ("owner", "admin")
    )
    if not is_privileged:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to update this task.",
        )

    if payload.status == "cancelled" and task["created_by"] != current_user.id and membership.get("role") not in ("owner", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the task creator or a family admin/owner can cancel a task.",
        )

    if task.get("status") == "cancelled" and payload.status and payload.status != "cancelled":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cancelled tasks cannot be transitioned to another status.",
        )

    _validate_assignee_and_activity(
        supabase,
        task["family_id"],
        payload.assigned_to,
        payload.activity_id,
    )

    updates: dict[str, object] = {}
    if payload.title is not None:
        trimmed = payload.title.strip()
        if not trimmed:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Title cannot be empty.")
        updates["title"] = trimmed
    if payload.description is not None:
        updates["description"] = payload.description.strip()
    if payload.assigned_to is not None:
        updates["assigned_to"] = payload.assigned_to or None
    if payload.activity_id is not None:
        updates["activity_id"] = payload.activity_id or None
    if payload.due_date is not None:
        updates["due_date"] = payload.due_date
    if payload.due_time is not None:
        updates["due_time"] = payload.due_time
    if payload.priority is not None:
        updates["priority"] = payload.priority
    if payload.status is not None:
        updates["status"] = payload.status
        if payload.status == "completed":
            updates["completed_at"] = datetime.now(timezone.utc).isoformat()
        else:
            updates["completed_at"] = None

    if not updates:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="No fields provided to update.")

    try:
        res = supabase.table("family_tasks").update(updates).eq("id", task_id).execute()
        updated = res.data[0] if res.data else {**task, **updates}

        if payload.assigned_to and payload.assigned_to != task.get("assigned_to") and payload.assigned_to != current_user.id:
            _create_notification(
                supabase,
                family_id=task["family_id"],
                user_id=payload.assigned_to,
                task_id=task_id,
                kind="task_reassigned",
                message=f"Task assigned to you: {updated['title']}",
            )
        if payload.due_date and payload.due_date != task.get("due_date") and updated.get("assigned_to") and updated.get("assigned_to") != current_user.id:
            _create_notification(
                supabase,
                family_id=task["family_id"],
                user_id=updated["assigned_to"],
                task_id=task_id,
                kind="task_deadline_changed",
                message=f"Deadline updated to {payload.due_date} for: {updated['title']}",
            )

        return _hydrate_tasks(supabase, [updated])[0]
    except APIError as exc:
        _handle_task_db_error(exc)


@router.post("/{task_id}/complete", response_model=TaskResponse)
async def complete_family_task(
    task_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> TaskResponse:
    """Mark a task as completed."""
    task, membership = _load_task_and_require_member(supabase, task_id, current_user.id)
    if (
        task["created_by"] != current_user.id
        and task.get("assigned_to") != current_user.id
        and membership.get("role") not in ("owner", "admin")
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to complete this task.")

    if task.get("status") == "cancelled":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cancelled tasks cannot be completed.")

    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        res = (
            supabase.table("family_tasks")
            .update({"status": "completed", "completed_at": now_iso})
            .eq("id", task_id)
            .execute()
        )
        updated = res.data[0] if res.data else {**task, "status": "completed", "completed_at": now_iso}
        if task["created_by"] != current_user.id:
            _create_notification(
                supabase,
                family_id=task["family_id"],
                user_id=task["created_by"],
                task_id=task_id,
                kind="task_completed",
                message=f"{current_user.full_name or 'A member'} completed: {task['title']}",
            )
        return _hydrate_tasks(supabase, [updated])[0]
    except APIError as exc:
        _handle_task_db_error(exc)


@router.post("/{task_id}/cancel", response_model=TaskResponse)
async def cancel_family_task(
    task_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> TaskResponse:
    """Cancel a task (creator or family owner/admin only)."""
    task, membership = _load_task_and_require_member(supabase, task_id, current_user.id)
    if task["created_by"] != current_user.id and membership.get("role") not in ("owner", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the task creator or a family admin/owner can cancel this task.",
        )

    try:
        res = (
            supabase.table("family_tasks")
            .update({"status": "cancelled"})
            .eq("id", task_id)
            .execute()
        )
        updated = res.data[0] if res.data else {**task, "status": "cancelled"}
        if task.get("assigned_to") and task.get("assigned_to") != current_user.id:
            _create_notification(
                supabase,
                family_id=task["family_id"],
                user_id=task["assigned_to"],
                task_id=task_id,
                kind="task_cancelled",
                message=f"Task cancelled: {task['title']}",
            )
        return _hydrate_tasks(supabase, [updated])[0]
    except APIError as exc:
        _handle_task_db_error(exc)
