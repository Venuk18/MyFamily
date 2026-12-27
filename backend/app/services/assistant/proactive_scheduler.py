import logging
import os
import socket
import uuid
from datetime import datetime, timezone

from postgrest.exceptions import APIError
from supabase import Client

from app.schemas_catchup import (
    ProactiveSchedulerHealthResponse,
    ProactiveSchedulerRunResponse,
)
from app.services.assistant.preference_service import get_member_preferences
from app.services.assistant.proactive_companion import deliver_proactive_message
from app.services.assistant.proactive_suggestions import evaluate_proactive_suggestion

logger = logging.getLogger(__name__)


def default_window_key() -> str:
    """Hourly UTC window key used for distributed idempotency across workers."""
    return f"proactive:{datetime.now(timezone.utc).strftime('%Y-%m-%dT%H')}"


def _acquire_scheduler_lock(supabase: Client, job_key: str, worker_id: str) -> bool:
    """
    Acquire a persistent distributed lock by inserting a unique job_key into
    proactive_scheduler_runs. Returns False if another worker already claimed it.
    """
    try:
        existing = (
            supabase.table("proactive_scheduler_runs")
            .select("id")
            .eq("job_key", job_key)
            .limit(1)
            .execute()
        )
        if existing.data:
            return False
        supabase.table("proactive_scheduler_runs").insert(
            {
                "id": str(uuid.uuid4()),
                "job_key": job_key,
                "worker_id": worker_id,
                "status": "running",
                "started_at": datetime.now(timezone.utc).isoformat(),
            }
        ).execute()
        return True
    except APIError as exc:
        msg = str(exc)
        if "duplicate" in msg.lower() or "23505" in msg:
            return False
        logger.warning("Scheduler lock error for %s: %s", job_key, msg)
        return False


def run_proactive_scheduler_cycle(
    supabase: Client,
    *,
    window_key: str | None = None,
    worker_id: str | None = None,
) -> ProactiveSchedulerRunResponse:
    """
    Evaluate all opted-in (user_id, family_id) pairs and deliver at most one
    eligible proactive assistant message per pair, with distributed worker locking
    and per-item retry handling.
    """
    job_key = window_key or default_window_key()
    wid = worker_id or f"{socket.gethostname()}-{os.getpid()}"

    if not _acquire_scheduler_lock(supabase, job_key, wid):
        return ProactiveSchedulerRunResponse(
            job_key=job_key,
            worker_id=wid,
            status="skipped_duplicate",
        )

    evaluated = 0
    delivered = 0
    skipped = 0

    try:
        opted_in_rows = (
            supabase.table("member_experience_preferences")
            .select("user_id, family_id, timezone")
            .eq("proactive_enabled", True)
            .execute()
            .data
            or []
        )
        for row in opted_in_rows:
            uid = row.get("user_id")
            fid = row.get("family_id")
            if not uid or not fid:
                continue
            evaluated += 1

            # Retry once on transient APIError
            attempts = 0
            while attempts < 2:
                attempts += 1
                try:
                    prefs = get_member_preferences(supabase, user_id=uid, family_id=fid)
                    res = evaluate_proactive_suggestion(
                        supabase,
                        user_id=uid,
                        family_id=fid,
                        timezone_name=prefs.timezone,
                        prefs=prefs,
                    )
                    if res.suggestion is not None:
                        sent = deliver_proactive_message(
                            supabase,
                            user_id=uid,
                            family_id=fid,
                            suggestion=res.suggestion,
                        )
                        if sent is not None:
                            delivered += 1
                        else:
                            skipped += 1
                    else:
                        skipped += 1
                    break
                except Exception as item_exc:
                    if attempts >= 2:
                        logger.warning(
                            "Proactive scheduler failed for user=%s family=%s: %s",
                            uid,
                            fid,
                            item_exc,
                        )
                        skipped += 1

        try:
            (
                supabase.table("proactive_scheduler_runs")
                .update(
                    {
                        "status": "completed",
                        "evaluated_count": evaluated,
                        "delivered_count": delivered,
                        "skipped_count": skipped,
                        "completed_at": datetime.now(timezone.utc).isoformat(),
                    }
                )
                .eq("job_key", job_key)
                .execute()
            )
        except APIError:
            pass

        return ProactiveSchedulerRunResponse(
            job_key=job_key,
            worker_id=wid,
            status="completed",
            evaluated_count=evaluated,
            delivered_count=delivered,
            skipped_count=skipped,
        )
    except Exception as exc:
        logger.error("Proactive scheduler cycle failed (%s): %s", job_key, exc)
        try:
            (
                supabase.table("proactive_scheduler_runs")
                .update(
                    {
                        "status": "failed",
                        "error_message": str(exc)[:400],
                        "completed_at": datetime.now(timezone.utc).isoformat(),
                    }
                )
                .eq("job_key", job_key)
                .execute()
            )
        except APIError:
            pass
        return ProactiveSchedulerRunResponse(
            job_key=job_key,
            worker_id=wid,
            status="failed",
            evaluated_count=evaluated,
            delivered_count=delivered,
            skipped_count=skipped,
            error_message=str(exc)[:400],
        )


def get_scheduler_health(supabase: Client) -> ProactiveSchedulerHealthResponse:
    enabled = os.getenv("ENABLE_PROACTIVE_SCHEDULER", "false").lower() == "true"
    try:
        rows = (
            supabase.table("proactive_scheduler_runs")
            .select("*")
            .order("started_at", desc=True)
            .limit(10)
            .execute()
            .data
            or []
        )
    except APIError:
        rows = []
    return ProactiveSchedulerHealthResponse(enabled=enabled, recent_runs=rows)
