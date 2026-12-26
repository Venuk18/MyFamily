from dataclasses import dataclass, field

from fastapi import HTTPException, status
from postgrest.exceptions import APIError
from supabase import Client

from app.schemas_catchup import AssistantSourceReference, CatchUpMessageInput, ExperiencePreferencesResponse
from app.services.assistant.intent_classifier import IntentClassification
from app.services.assistant.preference_service import (
    format_preferences_context,
    get_member_preferences,
)

MAX_RETRIEVED_MESSAGES = 60


@dataclass
class AuthorizedGroupContext:
    family_id: str
    family_name: str
    family_description: str
    family_kind: str
    member_names: list[str] = field(default_factory=list)
    member_directory: list[dict[str, str]] = field(default_factory=list)
    messages: list[CatchUpMessageInput] = field(default_factory=list)
    source_lookup: dict[str, AssistantSourceReference] = field(default_factory=dict)
    activities_summary: str = ""
    tasks_summary: str = ""
    valid_task_ids: set[str] = field(default_factory=set)
    games_summary: str = ""
    preferences: ExperiencePreferencesResponse | None = None
    preferences_summary: str = ""


def retrieve_authorized_context(
    supabase: Client,
    *,
    family_id: str,
    user_id: str,
    intent_info: IntentClassification,
) -> AuthorizedGroupContext:
    """
    Verify family membership and retrieve ONLY authorized group context
    (respecting conversation_participants so private DMs never leak).
    """
    membership_res = (
        supabase.table("family_members")
        .select("role")
        .eq("family_id", family_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not membership_res.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this family.",
        )

    fam_res = (
        supabase.table("families")
        .select("id, name, description, kind")
        .eq("id", family_id)
        .limit(1)
        .execute()
    )
    if not fam_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Family not found.")
    family_row = fam_res.data[0]

    fam_members_res = (
        supabase.table("family_members")
        .select("user_id")
        .eq("family_id", family_id)
        .execute()
    )
    fam_member_ids = [r["user_id"] for r in (fam_members_res.data or [])]
    profiles_by_id: dict[str, str] = {}
    if fam_member_ids:
        prof_res = (
            supabase.table("profiles")
            .select("id, full_name")
            .in_("id", fam_member_ids)
            .execute()
        )
        profiles_by_id = {p["id"]: (p.get("full_name") or "Member") for p in (prof_res.data or [])}

    authorized_messages: list[CatchUpMessageInput] = []
    source_lookup: dict[str, AssistantSourceReference] = {}

    if intent_info.needs_messages:
        try:
            fam_convs = (
                supabase.table("conversations")
                .select("id, title")
                .eq("family_id", family_id)
                .execute()
                .data
                or []
            )
            if fam_convs:
                fam_conv_ids = [c["id"] for c in fam_convs]
                title_by_conv = {c["id"]: c.get("title") or "Family Chat" for c in fam_convs}
                my_parts = (
                    supabase.table("conversation_participants")
                    .select("conversation_id")
                    .eq("user_id", user_id)
                    .in_("conversation_id", fam_conv_ids)
                    .execute()
                    .data
                    or []
                )
                allowed_conv_ids = [r["conversation_id"] for r in my_parts]
                if allowed_conv_ids:
                    msgs = (
                        supabase.table("messages")
                        .select("id, conversation_id, sender_id, content, created_at")
                        .in_("conversation_id", allowed_conv_ids)
                        .order("created_at", desc=True)
                        .limit(MAX_RETRIEVED_MESSAGES)
                        .execute()
                        .data
                        or []
                    )
                    for row in reversed(msgs):
                        content = (row.get("content") or "").strip()
                        if not content:
                            continue
                        sender_name = profiles_by_id.get(row["sender_id"], "Member")
                        conv_title = title_by_conv.get(row["conversation_id"], "Family Chat")
                        authorized_messages.append(
                            CatchUpMessageInput(
                                id=row["id"],
                                sender_id=row["sender_id"],
                                sender_name=sender_name,
                                timestamp=row["created_at"],
                                text=f"[{conv_title}] {content}",
                            )
                        )
                        source_lookup[row["id"]] = AssistantSourceReference(
                            message_id=row["id"],
                            conversation_id=row["conversation_id"],
                            conversation_title=conv_title,
                            sender_name=sender_name,
                            timestamp=row["created_at"],
                            snippet=content[:80] + ("…" if len(content) > 80 else ""),
                        )
        except APIError:
            pass

    activities_lines: list[str] = []
    if intent_info.needs_activities:
        try:
            act_rows = (
                supabase.table("family_activities")
                .select("id, title, category, activity_date, start_time, location, status")
                .eq("family_id", family_id)
                .order("activity_date")
                .limit(20)
                .execute()
                .data
                or []
            )
            if act_rows:
                act_ids = [a["id"] for a in act_rows]
                part_rows = (
                    supabase.table("family_activity_participants")
                    .select("activity_id, user_id, rsvp_status")
                    .in_("activity_id", act_ids)
                    .execute()
                    .data
                    or []
                )
                rsvps_by_act: dict[str, list[str]] = {}
                for p in part_rows:
                    uname = profiles_by_id.get(p["user_id"], "Member")
                    rsvps_by_act.setdefault(p["activity_id"], []).append(f"{uname}: {p['rsvp_status']}")
                for a in act_rows:
                    rsvp_str = ", ".join(rsvps_by_act.get(a["id"], [])) or "no participants"
                    activities_lines.append(
                        f"- {a['title']} ({a['category']}, status={a['status']}, date={a['activity_date']}, "
                        f"time={a.get('start_time') or 'TBD'}, location={a.get('location') or 'TBD'}) | RSVPs: {rsvp_str}"
                    )
        except APIError:
            pass

    tasks_lines: list[str] = []
    valid_task_ids: set[str] = set()
    if intent_info.needs_tasks:
        try:
            tasks_rows = (
                supabase.table("family_tasks")
                .select("id, title, status, priority, due_date, assigned_to")
                .eq("family_id", family_id)
                .limit(40)
                .execute()
                .data
                or []
            )
            for t in tasks_rows:
                valid_task_ids.add(t["id"])
                assignee_name = profiles_by_id.get(t["assigned_to"], "Unassigned") if t.get("assigned_to") else "Unassigned"
                tasks_lines.append(
                    f"- [task_id: {t['id']}] {t['title']} (status={t['status']}, priority={t['priority']}, "
                    f"due={t.get('due_date') or 'none'}, assigned_to={assignee_name})"
                )
        except APIError:
            pass

    games_lines: list[str] = []
    if intent_info.needs_games:
        try:
            game_rows = (
                supabase.table("game_sessions")
                .select("id, title, status, difficulty, total_rounds, current_round")
                .eq("family_id", family_id)
                .order("created_at", desc=True)
                .limit(10)
                .execute()
                .data
                or []
            )
            for g in game_rows:
                games_lines.append(
                    f"- {g['title']} (status={g['status']}, difficulty={g['difficulty']}, "
                    f"round={g.get('current_round', 0)}/{g.get('total_rounds', 0)})"
                )
        except APIError:
            pass

    prefs = get_member_preferences(supabase, user_id=user_id, family_id=family_id)
    prefs_summary = format_preferences_context(prefs)

    return AuthorizedGroupContext(
        family_id=family_id,
        family_name=family_row["name"],
        family_description=family_row.get("description") or "",
        family_kind=family_row.get("kind") or "family",
        member_names=list(profiles_by_id.values()),
        member_directory=[{"id": uid, "name": name} for uid, name in profiles_by_id.items()],
        messages=authorized_messages,
        source_lookup=source_lookup,
        activities_summary="\n".join(activities_lines),
        tasks_summary="\n".join(tasks_lines),
        valid_task_ids=valid_task_ids,
        games_summary="\n".join(games_lines),
        preferences=prefs,
        preferences_summary=prefs_summary,
    )
