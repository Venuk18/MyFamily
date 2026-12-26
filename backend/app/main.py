from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.routes import activities, assistant, catchup, conversations, dev, families, games, invitations, profiles, tasks, voice

settings = get_settings()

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
app.include_router(families.router)
app.include_router(invitations.router)
app.include_router(conversations.router)
app.include_router(activities.router)
app.include_router(games.router)
app.include_router(tasks.router)
app.include_router(catchup.router)
app.include_router(assistant.router)
app.include_router(voice.router)
app.include_router(dev.router)


@app.get("/health", tags=["health"])
async def health() -> dict[str, str]:
    """Report whether the API process is responding."""
    return {
        "status": "ok",
        "service": "my-family-api",
        "environment": get_settings().app_env,
    }
