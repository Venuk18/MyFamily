import json
from pathlib import Path

from fastapi import APIRouter, HTTPException, status

from app.config import get_settings

router = APIRouter(prefix="/api/dev", tags=["dev"])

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
