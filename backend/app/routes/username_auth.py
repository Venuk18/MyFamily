import re
import time
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from supabase import Client

from app.services.sarvam import SUPPORTED_TRANSLATION_LANGUAGES, normalize_language_code
from app.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/auth", tags=["auth"])
_signup_attempts: dict[str, deque[float]] = defaultdict(deque)


class UsernameSignup(BaseModel):
    username: str = Field(pattern=r"^[a-z0-9_]{3,30}$")
    full_name: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=8, max_length=128)
    preferred_language: str = Field(default="en-IN", min_length=2, max_length=16)


def _limit_signup(key: str) -> None:
    now = time.monotonic()
    attempts = _signup_attempts[key]
    while attempts and now - attempts[0] >= 60:
        attempts.popleft()
    if len(attempts) >= 10:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                            detail="Too many registration attempts. Please try again in a minute.")
    attempts.append(now)


@router.post("/register-username", status_code=status.HTTP_201_CREATED)
def register_username(payload: UsernameSignup, request: Request,
                      supabase: Client = Depends(get_supabase_admin)) -> dict[str, str]:
    """Create a username account without sending confirmation emails and persist preferred language."""
    _limit_signup(request.client.host if request.client else "unknown")
    name = payload.full_name.strip()
    if len(name) < 2:
        raise HTTPException(status_code=422, detail="Please enter your display name.")
    norm_lang = normalize_language_code(payload.preferred_language)
    if norm_lang not in SUPPORTED_TRANSLATION_LANGUAGES:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported preferred language '{payload.preferred_language}'.",
        )
    existing = supabase.table("profiles").select("id").eq("username", payload.username).limit(1).execute()
    if existing.data:
        raise HTTPException(status_code=409, detail="That username is already taken.")
    try:
        created = supabase.auth.admin.create_user({
            "email": f"{payload.username}@myfamily.invalid",
            "password": payload.password,
            "email_confirm": True,
            "user_metadata": {
                "full_name": name,
                "username": payload.username,
                "preferred_language": norm_lang,
            },
        })
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Could not create this account. Try another username.") from exc

    # Best-effort sync to public.profiles.preferred_language when migration 005 is applied.
    # Always persisted in auth.users.user_metadata so login/device sync works immediately either way.
    created_user_id = getattr(getattr(created, "user", None), "id", None)
    if created_user_id:
        try:
            supabase.table("profiles").update({"preferred_language": norm_lang}).eq("id", created_user_id).execute()
        except Exception:
            pass
    return {"username": payload.username, "preferred_language": norm_lang}
