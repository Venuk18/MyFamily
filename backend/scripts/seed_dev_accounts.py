"""
Development-only seed script for MyFamily Phase 4.

Creates 10 real Supabase Auth users, their public.profiles records,
The Sharma Family (6 members), The College Friends (6 members),
group & direct conversations, and realistic initial messages.

Requires APP_ENV=development and never overwrites existing passwords or deletes users.
Saves generated credentials locally to <repo-root>/test_accounts.json (gitignored).
"""

from __future__ import annotations

import json
import secrets
import sys
from pathlib import Path

from postgrest.exceptions import APIError

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.config import get_settings  # noqa: E402
from app.supabase_client import get_supabase_admin  # noqa: E402

TEST_USERS = [
    {"full_name": "Rajesh Sharma", "username": "rajesh"},
    {"full_name": "Sunita Sharma", "username": "sunita"},
    {"full_name": "Arjun Sharma", "username": "arjun"},
    {"full_name": "Priya Sharma", "username": "priya"},
    {"full_name": "Amit Sharma", "username": "amit"},
    {"full_name": "Ananya Sharma", "username": "ananya"},
    {"full_name": "Rahul Verma", "username": "rahul"},
    {"full_name": "Karthik Reddy", "username": "karthik"},
    {"full_name": "Neha Kapoor", "username": "neha"},
    {"full_name": "Sneha Iyer", "username": "sneha"},
]

OUTPUT_FILE = REPO_ROOT / "test_accounts.json"


def _load_existing_accounts() -> dict[str, dict]:
    if not OUTPUT_FILE.exists():
        return {}
    try:
        data = json.loads(OUTPUT_FILE.read_text(encoding="utf-8"))
        return {item["username"]: item for item in data if isinstance(item, dict) and "username" in item}
    except Exception:
        return {}


def _find_auth_user_by_email(supabase, email: str):
    page = 1
    while True:
        users = supabase.auth.admin.list_users(page=page, per_page=100)
        if not users:
            return None
        for u in users:
            if (getattr(u, "email", "") or "").lower() == email.lower():
                return u
        if len(users) < 100:
            return None
        page += 1


def seed_users() -> dict[str, dict]:
    settings = get_settings()
    if settings.app_env.lower() != "development":
        raise RuntimeError(f"Refusing to seed test accounts when APP_ENV={settings.app_env!r} (must be 'development').")

    supabase = get_supabase_admin()
    existing_local = _load_existing_accounts()
    seeded: list[dict] = []

    for spec in TEST_USERS:
        username = spec["username"]
        full_name = spec["full_name"]
        email = f"{username}.dev@myfamily.local"
        avatar_url = f"https://api.dicebear.com/9.x/initials/svg?seed={full_name.replace(' ', '%20')}"

        existing_user = _find_auth_user_by_email(supabase, email)
        if existing_user is not None:
            user_id = existing_user.id
            password = existing_local.get(username, {}).get("password", "<existing-password-preserved>")
            print(f"[SKIP AUTH] {username} ({email}) already exists -> {user_id}")
        else:
            password = f"MyFam!{secrets.token_urlsafe(12)}"
            res = supabase.auth.admin.create_user(
                {
                    "email": email,
                    "password": password,
                    "email_confirm": True,
                    "user_metadata": {
                        "full_name": full_name,
                        "username": username,
                    },
                }
            )
            user_id = res.user.id
            print(f"[CREATED AUTH] {username} ({email}) -> {user_id}")

        # Ensure public.profiles record exists and has username/avatar
        supabase.table("profiles").upsert(
            {
                "id": user_id,
                "email": email,
                "username": username,
                "full_name": full_name,
                "avatar_url": avatar_url,
            },
            on_conflict="id",
        ).execute()

        seeded.append(
            {
                "full_name": full_name,
                "username": username,
                "email": email,
                "password": password,
                "user_id": user_id,
                "avatar_url": avatar_url,
            }
        )

    OUTPUT_FILE.write_text(json.dumps(seeded, indent=2), encoding="utf-8")
    print(f"Saved {len(seeded)} accounts to {OUTPUT_FILE}")
    return {item["username"]: item for item in seeded}


def _ensure_group(
    supabase,
    *,
    name: str,
    kind: str,
    description: str,
    owner_id: str,
    members: list[tuple[str, str]],
) -> str:
    existing = (
        supabase.table("families")
        .select("id")
        .eq("name", name)
        .limit(1)
        .execute()
    )
    if existing.data:
        family_id = existing.data[0]["id"]
    else:
        created = (
            supabase.table("families")
            .insert(
                {
                    "name": name,
                    "kind": kind,
                    "description": description,
                    "created_by": owner_id,
                }
            )
            .execute()
        )
        family_id = created.data[0]["id"]
        print(f"[CREATED GROUP] {name} ({kind}) -> {family_id}")

    for user_id, role in members:
        supabase.table("family_members").upsert(
            {
                "family_id": family_id,
                "user_id": user_id,
                "role": role,
            },
            on_conflict="family_id,user_id",
        ).execute()

    return family_id


def _ensure_conversation(
    supabase,
    *,
    family_id: str | None,
    kind: str,
    title: str,
    created_by: str,
    participant_ids: list[str],
    initial_messages: list[tuple[str, str]],
) -> str:
    query = supabase.table("conversations").select("id").eq("kind", kind).eq("title", title)
    if family_id:
        query = query.eq("family_id", family_id)
    existing = query.limit(1).execute()

    if existing.data:
        conv_id = existing.data[0]["id"]
    else:
        created = (
            supabase.table("conversations")
            .insert(
                {
                    "family_id": family_id,
                    "kind": kind,
                    "title": title,
                    "created_by": created_by,
                }
            )
            .execute()
        )
        conv_id = created.data[0]["id"]
        print(f"[CREATED CONVERSATION] {title} ({kind}) -> {conv_id}")

    for uid in participant_ids:
        supabase.table("conversation_participants").upsert(
            {
                "conversation_id": conv_id,
                "user_id": uid,
            },
            on_conflict="conversation_id,user_id",
        ).execute()

    existing_msgs = (
        supabase.table("messages")
        .select("id")
        .eq("conversation_id", conv_id)
        .limit(1)
        .execute()
    )
    if not existing_msgs.data:
        for sender_id, content in initial_messages:
            supabase.table("messages").insert(
                {
                    "conversation_id": conv_id,
                    "sender_id": sender_id,
                    "content": content,
                }
            ).execute()
        print(f"[SEEDED MESSAGES] {len(initial_messages)} messages in {title}")

    return conv_id


def seed_groups_and_messages(accounts: dict[str, dict]) -> None:
    supabase = get_supabase_admin()
    try:
        supabase.table("conversations").select("id").limit(1).execute()
    except APIError as exc:
        print(
            "[WARN] Skipping groups/messages seeding because migration "
            "004_groups_and_messaging.sql has not been applied yet:",
            getattr(exc, "message", str(exc)),
        )
        return

    sharma_id = _ensure_group(
        supabase,
        name="The Sharma Family",
        kind="family",
        description="Home, weekend plans, and family updates.",
        owner_id=accounts["rajesh"]["user_id"],
        members=[
            (accounts["rajesh"]["user_id"], "owner"),
            (accounts["sunita"]["user_id"], "admin"),
            (accounts["arjun"]["user_id"], "member"),
            (accounts["priya"]["user_id"], "member"),
            (accounts["amit"]["user_id"], "member"),
            (accounts["ananya"]["user_id"], "member"),
        ],
    )

    friends_id = _ensure_group(
        supabase,
        name="The College Friends",
        kind="friends",
        description="Reunions, road trips, and weekend catch-ups.",
        owner_id=accounts["arjun"]["user_id"],
        members=[
            (accounts["arjun"]["user_id"], "owner"),
            (accounts["priya"]["user_id"], "admin"),
            (accounts["rahul"]["user_id"], "member"),
            (accounts["karthik"]["user_id"], "member"),
            (accounts["neha"]["user_id"], "member"),
            (accounts["sneha"]["user_id"], "member"),
        ],
    )

    _ensure_conversation(
        supabase,
        family_id=sharma_id,
        kind="group",
        title="Main Family Group",
        created_by=accounts["rajesh"]["user_id"],
        participant_ids=[
            accounts[u]["user_id"]
            for u in ("rajesh", "sunita", "arjun", "priya", "amit", "ananya")
        ],
        initial_messages=[
            (accounts["sunita"]["user_id"], "Good morning everyone! Should we host Sunday family lunch at 1:00 PM?"),
            (accounts["amit"]["user_id"], "Sunday works best for us. Ananya has a Saturday morning workshop."),
            (accounts["priya"]["user_id"], "Agreed on Sunday! Let's move it from Saturday Jan 3 to Sunday Jan 4."),
            (accounts["rajesh"]["user_id"], "Decision locked: Sunday Jan 4 at 1:00 PM at our home. I'll handle catering."),
            (accounts["ananya"]["user_id"], "I'm bringing mango cheesecake and putting together the family photo slideshow."),
            (accounts["sunita"]["user_id"], "@arjun Can you pick up the framed family portrait on Friday and bring the speaker?"),
        ],
    )

    _ensure_conversation(
        supabase,
        family_id=friends_id,
        kind="group",
        title="The College Friends",
        created_by=accounts["arjun"]["user_id"],
        participant_ids=[
            accounts[u]["user_id"]
            for u in ("arjun", "priya", "rahul", "karthik", "neha", "sneha")
        ],
        initial_messages=[
            (accounts["rahul"]["user_id"], "Hey everyone! Are we still on for the Coorg coffee estate trip next month?"),
            (accounts["karthik"]["user_id"], "Count me in! I can drive from Bangalore on Friday evening."),
            (accounts["neha"]["user_id"], "Let's book the homestay by Wednesday before prices go up."),
            (accounts["sneha"]["user_id"], "I'll share the homestay options tonight. @arjun check if Priya is joining too!"),
        ],
    )

    _ensure_conversation(
        supabase,
        family_id=None,
        kind="direct",
        title="Sunita & Arjun",
        created_by=accounts["sunita"]["user_id"],
        participant_ids=[accounts["sunita"]["user_id"], accounts["arjun"]["user_id"]],
        initial_messages=[
            (accounts["sunita"]["user_id"], "Beta, I packed your favorite besan laddoos for Sunday!"),
            (accounts["arjun"]["user_id"], "Thanks Mum! Looking forward to Sunday lunch."),
        ],
    )


if __name__ == "__main__":
    accts = seed_users()
    seed_groups_and_messages(accts)
