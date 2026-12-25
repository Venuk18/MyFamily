from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routes import assistant, catchup, families, invitations, profiles

settings = get_settings()

app = FastAPI(
    title="My Family API",
    description="Backend services for the My Family platform.",
    version="0.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_origin],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

app.include_router(profiles.router)
app.include_router(families.router)
app.include_router(invitations.router)
app.include_router(catchup.router)
app.include_router(assistant.router)


@app.get("/health", tags=["health"])
async def health() -> dict[str, str]:
    """Report whether the API process is responding."""
    return {
        "status": "ok",
        "service": "my-family-api",
        "environment": get_settings().app_env,
    }
