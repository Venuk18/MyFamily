import asyncio
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.routes import activities, assistant, catchup, conversations, dev, families, games, invitations, occasions_polls, profiles, tasks, voice, username_auth
from app.services.assistant.proactive_scheduler import run_proactive_scheduler_cycle
from app.supabase_client import get_supabase_admin

settings = get_settings()
_logger = logging.getLogger(__name__)


async def _proactive_scheduler_loop(stop_event: asyncio.Event) -> None:
    interval_sec = max(300, int(os.getenv("PROACTIVE_SCHEDULER_INTERVAL_SECONDS", "1800")))
    while not stop_event.is_set():
        try:
            supabase = get_supabase_admin()
            run_proactive_scheduler_cycle(supabase)
        except Exception as exc:
            _logger.warning("Background proactive scheduler iteration skipped: %s", exc)
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval_sec)
        except asyncio.TimeoutError:
            pass


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    stop_event = asyncio.Event()
    task: asyncio.Task | None = None
    if os.getenv("ENABLE_PROACTIVE_SCHEDULER", "false").lower() == "true":
        task = asyncio.create_task(_proactive_scheduler_loop(stop_event))
    try:
        yield
    finally:
        if task is not None:
            stop_event.set()
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

allowed_origins = list(
    dict.fromkeys(
        [
            settings.frontend_origin,
            "http://localhost:5173",
            "http://127.0.0.1:5173",
        ]
    )
)

app = FastAPI(
    title="My Family API",
    description="Backend services for the My Family platform.",
    version="0.2.0",
    lifespan=_lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Ensure unhandled 500 errors include CORS headers for allowed origins."""
    origin = request.headers.get("origin")
    headers: dict[str, str] = {}
    if origin and origin in allowed_origins:
        headers["Access-Control-Allow-Origin"] = origin
        headers["Access-Control-Allow-Credentials"] = "true"
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error."},
        headers=headers,
    )


app.include_router(profiles.router)
app.include_router(username_auth.router)
app.include_router(families.router)
app.include_router(invitations.router)
app.include_router(occasions_polls.router)
app.include_router(conversations.router)
app.include_router(activities.router)
app.include_router(games.router)
app.include_router(tasks.router)
app.include_router(catchup.router)
app.include_router(assistant.router)
app.include_router(voice.router)
app.include_router(dev.router)
app.include_router(dev.demo_router)


@app.get("/health", tags=["health"])
async def health() -> dict[str, str]:
    """Report whether the API process is responding."""
    return {
        "status": "ok",
        "service": "my-family-api",
        "environment": get_settings().app_env,
    }
