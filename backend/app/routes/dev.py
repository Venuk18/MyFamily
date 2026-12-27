import json
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, status
from postgrest.exceptions import APIError
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.config import get_settings
from app.routes.profiles import is_demo_account_eligible
from app.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/dev", tags=["dev"])
demo_router = APIRouter(prefix="/api/demo", tags=["demo"])

_TEST_ACCOUNTS_PATH = Path(__file__).resolve().parents[3] / "test_accounts.json"


@router.get("/accounts")
async def list_dev_accounts() -> list[dict]:
    """Return local seeded test accounts in development mode only."""
    settings = get_settings()
    if settings.app_env.lower() != "development":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Not found.",
        )
    if not _TEST_ACCOUNTS_PATH.exists():
        return []
    try:
        data = json.loads(_TEST_ACCOUNTS_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


@demo_router.get("/access")
async def check_demo_access(
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> dict[str, bool | str]:
    """Verify on the backend whether the authenticated user is a designated demo account."""
    row: dict | None = None
    try:
        res = (
            supabase.table("profiles")
            .select("id, email, is_demo_account")
            .eq("id", current_user.id)
            .limit(1)
            .execute()
        )
        row = res.data[0] if res.data else None
    except APIError as exc:
        if getattr(exc, "code", None) in ("42703", "PGRST204"):
            res = (
                supabase.table("profiles")
                .select("id, email")
                .eq("id", current_user.id)
                .limit(1)
                .execute()
            )
            row = res.data[0] if res.data else None
        else:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Could not verify demo eligibility.",
            ) from exc

    if not is_demo_account_eligible(row, current_user.email):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Demo access is restricted to designated demo accounts.",
        )
    return {"demo_access": True, "user_id": current_user.id}
