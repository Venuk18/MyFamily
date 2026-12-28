import re
import time
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from supabase import Client

from app.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/auth", tags=["auth"])
_signup_attempts: dict[str, deque[float]] = defaultdict(deque)


class UsernameSignup(BaseModel):
    username: str = Field(pattern=r"^[a-z0-9_]{3,30}$")
    full_name: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=8, max_length=128)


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
    """Create a username account without sending confirmation emails."""
    _limit_signup(request.client.host if request.client else "unknown")
    name = payload.full_name.strip()
    if len(name) < 2:
        raise HTTPException(status_code=422, detail="Please enter your display name.")
    existing = supabase.table("profiles").select("id").eq("username", payload.username).limit(1).execute()
    if existing.data:
        raise HTTPException(status_code=409, detail="That username is already taken.")
    try:
        supabase.auth.admin.create_user({
            "email": f"{payload.username}@myfamily.invalid",
            "password": payload.password,
            "email_confirm": True,
            "user_metadata": {"full_name": name, "username": payload.username},
        })
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Could not create this account. Try another username.") from exc
    return {"username": payload.username}
