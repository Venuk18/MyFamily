import secrets
import string
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from postgrest.exceptions import APIError
from supabase import Client

from app.auth import AuthenticatedUser, get_current_user
from app.routes.activities import _require_family_member
from app.schemas_catchup import CatchUpMessageInput
from app.schemas_games import (
    GameAnswerRevealItem,
    GameGenerateRequest,
    GamePlayerResponse,
    GameQuestionPublicResponse,
    GameReadyRequest,
    GameRespondRequest,
    GameScoreResponse,
    GameSessionCreateRequest,
    GameSessionDetailResponse,
    GameSessionSummaryResponse,
    GameSubmitAnswerRequest,
    GameWheelSpinRequest,
    GeneratedGamePreview,
)
from app.services.assistant.preference_service import (
    format_preferences_context,
    get_member_preferences,
)
from app.services.games_ai import MAX_GAME_CONTEXT_MESSAGES, generate_who_knows_best_game
from app.services.game_rules import rock_paper_scissors_points
from app.services.sarvam import (
    SarvamAPIError,
    SarvamConfigError,
    SarvamMalformedResponseError,
    SarvamRateLimitError,
    SarvamTimeoutError,
)
from app.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/v1/games", tags=["games"])


def _generate_session_code() -> str:
    alphabet = string.ascii_uppercase + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(6))


def _handle_game_db_error(exc: APIError) -> None:
    msg = str(exc)
    if "game_sessions" in msg or "PGRST205" in msg or "42P01" in msg:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Multiplayer game tables are not initialized. Apply migrations 009 and 012.",
        ) from exc
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Game database operation failed.",
    ) from exc


def _load_session_and_require_member(
    supabase: Client, session_id: str, user_id: str
) -> tuple[dict, dict]:
    try:
        res = (
            supabase.table("game_sessions")
            .select("*")
            .eq("id", session_id)
            .limit(1)
            .execute()
        )
    except APIError as exc:
        _handle_game_db_error(exc)
    if not res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Game session not found.")
    session = res.data[0]
    membership = _require_family_member(supabase, session["family_id"], user_id)
    return session, membership


def _require_host_or_admin(session: dict, membership: dict, user_id: str) -> None:
    if session["created_by"] != user_id and membership.get("role") not in ("owner", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the game host or a family admin/owner can perform this action.",
        )


def _load_profiles_map(supabase: Client, user_ids: list[str]) -> dict[str, dict]:
    if not user_ids:
        return {}
    res = (
        supabase.table("profiles")
        .select("id, full_name, avatar_url")
        .in_("id", list(dict.fromkeys(user_ids)))
        .execute()
    )
    return {p["id"]: p for p in (res.data or [])}


def _compute_remaining_seconds(q_row: dict, is_paused: bool) -> int | None:
    limit_sec = q_row.get("time_limit_seconds")
    started_raw = q_row.get("round_started_at")
    if not isinstance(limit_sec, int) or not started_raw:
        return limit_sec if isinstance(limit_sec, int) else None
    if is_paused:
        return limit_sec
    try:
        started_dt = datetime.fromisoformat(str(started_raw).replace("Z", "+00:00"))
        if started_dt.tzinfo is None:
            started_dt = started_dt.replace(tzinfo=timezone.utc)
        elapsed = (datetime.now(timezone.utc) - started_dt).total_seconds()
        return max(0, int(limit_sec - elapsed))
    except ValueError:
        return limit_sec


def _build_host_announcement(
    *,
    session: dict,
    players: list[GamePlayerResponse],
    answered_user_ids: list[str],
    winners: list[GameScoreResponse],
) -> str:
    personality = session.get("host_personality") or "energetic"
    g_status = session.get("status") or "lobby"
    r_phase = session.get("round_phase") or "lobby"
    curr_round = int(session.get("current_round", 0))
    total_rounds = int(session.get("total_rounds", 0))
    min_players = int(session.get("min_players", 2))
    joined = [p for p in players if p.status == "joined"]

    if g_status == "cancelled":
        return "This game session has been cancelled by the host."
    if g_status == "completed":
        if winners:
            names = " & ".join(w.full_name for w in winners)
            return f"Congratulations {names}! Victory with {winners[0].score} points!"
        return "Game complete! Thanks for playing together."
    if g_status == "lobby":
        if len(joined) >= min_players:
            ready_count = sum(1 for p in joined if p.is_ready)
            if ready_count == len(joined):
                return (
                    "Everyone is here and ready! Let's begin!"
                    if personality in ("energetic", "funny")
                    else "All players are ready. The host may start Round 1."
                )
            return f"{len(joined)} players joined ({ready_count} ready). Host can start whenever ready!"
        return f"Waiting in the lobby ({len(joined)}/{min_players} minimum players joined)."

    if session.get("is_paused"):
        return f"Round {curr_round} is paused by the host."

    if r_phase == "question":
        answered_set = set(answered_user_ids)
        submitted = [p.full_name.split()[0] for p in joined if p.user_id in answered_set]
        pending = [p.full_name.split()[0] for p in joined if p.user_id not in answered_set]
        prefix = "Final round! Everything is still open. " if curr_round == total_rounds else f"Round {curr_round} is live! "
        if submitted and pending:
            return f"{prefix}{', '.join(submitted)} submitted. {', '.join(pending)} still thinking."
        if submitted and not pending:
            return f"{prefix}All {len(submitted)} players have submitted! Ready for the reveal."
        return f"{prefix}Waiting for player submissions."

    if r_phase == "reveal":
        return f"Round {curr_round} complete! Check out the reveal and live standings."
    return ""


def _build_session_detail(
    supabase: Client, session: dict, current_user_id: str
) -> GameSessionDetailResponse:
    sid = session["id"]
    fam_res = (
        supabase.table("families")
        .select("id, name")
        .eq("id", session["family_id"])
        .limit(1)
        .execute()
    )
    family_name = fam_res.data[0]["name"] if fam_res.data else "Group"

    players_rows = (
        supabase.table("game_session_players")
        .select("*")
        .eq("session_id", sid)
        .execute()
        .data
        or []
    )
    scores_rows = (
        supabase.table("game_scores")
        .select("*")
        .eq("session_id", sid)
        .execute()
        .data
        or []
    )
    questions_rows = (
        supabase.table("game_questions")
        .select("*")
        .eq("session_id", sid)
        .order("round_number")
        .execute()
        .data
        or []
    )

    all_uids = [r["user_id"] for r in players_rows] + [r["user_id"] for r in scores_rows]
    profiles = _load_profiles_map(supabase, all_uids)

    players = [
        GamePlayerResponse(
            user_id=r["user_id"],
            full_name=(profiles.get(r["user_id"], {}).get("full_name") or "Member"),
            avatar_url=profiles.get(r["user_id"], {}).get("avatar_url"),
            status=r["status"],
            is_ready=bool(r.get("is_ready", False)),
            joined_at=r.get("joined_at"),
        )
        for r in players_rows
    ]

    sorted_scores = sorted(
        scores_rows,
        key=lambda r: (-int(r.get("score", 0)), -int(r.get("correct_count", 0)), r["user_id"]),
    )
    leaderboard = [
        GameScoreResponse(
            user_id=r["user_id"],
            full_name=(profiles.get(r["user_id"], {}).get("full_name") or "Member"),
            score=int(r.get("score", 0)),
            correct_count=int(r.get("correct_count", 0)),
            answered_count=int(r.get("answered_count", 0)),
            rank=idx + 1,
        )
        for idx, r in enumerate(sorted_scores)
    ]

    winners: list[GameScoreResponse] = []
    if session.get("status") == "completed" and leaderboard:
        top_score = leaderboard[0].score
        winners = [s for s in leaderboard if s.score == top_score]

    current_round = int(session.get("current_round", 0))
    round_phase = session.get("round_phase") or "lobby"
    is_paused = bool(session.get("is_paused", False))
    current_q_row = next(
        (q for q in questions_rows if int(q["round_number"]) == current_round),
        None,
    )

    current_question: GameQuestionPublicResponse | None = None
    my_answer_idx: int | None = None
    my_response_text: str | None = None
    my_target_user_id: str | None = None
    answered_user_ids: list[str] = []
    round_answers: list[GameAnswerRevealItem] = []

    if current_q_row is not None:
        reveal_allowed = round_phase in ("reveal", "completed")
        raw_correct = current_q_row.get("correct_option_index")
        current_question = GameQuestionPublicResponse(
            id=current_q_row["id"],
            round_number=int(current_q_row["round_number"]),
            round_title=current_q_row.get("round_title") or f"Round {current_q_row['round_number']}",
            instructions=current_q_row.get("instructions") or "",
            prompt=current_q_row["prompt"],
            response_type=current_q_row.get("response_type") or "multiple_choice",
            options=list(current_q_row.get("options") or []),
            time_limit_seconds=current_q_row.get("time_limit_seconds"),
            remaining_seconds=_compute_remaining_seconds(current_q_row, is_paused)
            if round_phase == "question"
            else None,
            hint=current_q_row.get("hint"),
            points=int(current_q_row.get("points", 100)),
            correct_option_index=int(raw_correct) if (reveal_allowed and raw_correct is not None) else None,
            explanation=(current_q_row.get("explanation") or "") if reveal_allowed else None,
        )
        ans_rows = (
            supabase.table("game_answers")
            .select("*")
            .eq("question_id", current_q_row["id"])
            .execute()
            .data
            or []
        )
        answered_user_ids = [a["user_id"] for a in ans_rows]
        for a in ans_rows:
            if a["user_id"] == current_user_id:
                my_answer_idx = a.get("selected_option_index")
                my_response_text = a.get("response_text")
                my_target_user_id = a.get("target_user_id")
        if reveal_allowed:
            target_ids = [a["target_user_id"] for a in ans_rows if a.get("target_user_id")]
            if target_ids:
                profiles.update(_load_profiles_map(supabase, target_ids))
            round_answers = [
                GameAnswerRevealItem(
                    user_id=a["user_id"],
                    full_name=(profiles.get(a["user_id"], {}).get("full_name") or "Member"),
                    selected_option_index=a.get("selected_option_index"),
                    response_text=a.get("response_text"),
                    target_user_id=a.get("target_user_id"),
                    target_user_name=(
                        profiles.get(a["target_user_id"], {}).get("full_name")
                        if a.get("target_user_id")
                        else None
                    ),
                    is_correct=bool(a.get("is_correct", False)),
                    points_awarded=int(a.get("points_awarded", 0)) + int(a.get("bonus_points", 0)),
                )
                for a in ans_rows
            ]

    host_announcement = _build_host_announcement(
        session=session,
        players=players,
        answered_user_ids=answered_user_ids,
        winners=winners,
    )

    wheel_spin_index = None
    wheel_spun_at = None
    if session.get("game_type") == "spin_wheel_challenge" and current_round > 0:
        try:
            spins = (supabase.table("game_wheel_spins").select("segment_index, created_at")
                     .eq("session_id", sid).eq("round_number", current_round).limit(1).execute().data or [])
            wheel_spin_index = spins[0]["segment_index"] if spins else None
            wheel_spun_at = spins[0].get("created_at") if spins else None
        except APIError:
            # Older installations can still read existing game sessions.
            pass

    return GameSessionDetailResponse(
        id=sid,
        family_id=session["family_id"],
        family_name=family_name,
        activity_id=session.get("activity_id"),
        title=session["title"],
        description=session.get("description") or "",
        game_type=session.get("game_type") or "custom_ai_game",
        category=session.get("category") or "social_bonding",
        difficulty=session.get("difficulty") or "easy",
        estimated_duration_minutes=int(session.get("estimated_duration_minutes") or 20),
        min_players=int(session.get("min_players", 2)),
        max_participants=int(session.get("max_participants") or 12),
        participation_modes=list(session.get("participation_modes") or ["in_person", "remote", "hybrid"]),
        objective=session.get("objective") or "",
        winning_conditions=session.get("winning_conditions") or "",
        scoring_model=session.get("scoring_model") or "points",
        materials=list(session.get("materials") or []),
        host_personality=session.get("host_personality") or "energetic",
        visibility=session.get("visibility") or "family",
        is_paused=is_paused,
        session_code=session.get("session_code"),
        host_announcement=host_announcement,
        instructions=list(session.get("instructions") or []),
        rules=list(session.get("rules") or []),
        total_rounds=int(session.get("total_rounds", len(questions_rows))),
        current_round=current_round,
        round_phase=round_phase,
        status=session.get("status") or "lobby",
        created_by=session["created_by"],
        created_at=session.get("created_at"),
        players=players,
        current_question=current_question,
        my_answer_option_index=my_answer_idx,
        my_response_text=my_response_text,
        my_target_user_id=my_target_user_id,
        answered_user_ids=answered_user_ids,
        round_answers=round_answers,
        leaderboard=leaderboard,
        winners=winners,
        wheel_spin_index=wheel_spin_index,
        wheel_spun_at=wheel_spun_at,
        reveal_started_at=session.get("updated_at") if round_phase == "reveal" else None,
    )


@router.post("/generate", response_model=GeneratedGamePreview)
async def generate_game_preview(
    payload: GameGenerateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GeneratedGamePreview:
    """Generate a varied, personalized multiplayer game preview without writing to DB."""
    _require_family_member(supabase, payload.family_id, current_user.id)

    fam_res = (
        supabase.table("families")
        .select("id, name, kind")
        .eq("id", payload.family_id)
        .limit(1)
        .execute()
    )
    if not fam_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Family not found.")
    fam = fam_res.data[0]

    members_res = (
        supabase.table("family_members")
        .select("user_id")
        .eq("family_id", payload.family_id)
        .execute()
    )
    member_ids = [r["user_id"] for r in (members_res.data or [])]
    profiles = _load_profiles_map(supabase, member_ids)
    member_names = [p.get("full_name") or "Member" for p in profiles.values()]

    # Anti-repetition: load recent game titles in this family
    recent_titles = list(payload.avoid_titles)
    try:
        recent_rows = (
            supabase.table("game_sessions")
            .select("title")
            .eq("family_id", payload.family_id)
            .order("created_at", desc=True)
            .limit(8)
            .execute()
            .data
            or []
        )
        for r in recent_rows:
            if r.get("title") and r["title"] not in recent_titles:
                recent_titles.append(r["title"])
    except APIError:
        pass

    prefs = get_member_preferences(supabase, user_id=current_user.id, family_id=payload.family_id)
    prefs_summary = format_preferences_context(prefs)

    # Load only conversations in this family where current_user is a participant
    authorized_messages: list[CatchUpMessageInput] = []
    try:
        fam_convs = (
            supabase.table("conversations")
            .select("id, title")
            .eq("family_id", payload.family_id)
            .execute()
            .data
            or []
        )
        if fam_convs:
            conv_ids = [c["id"] for c in fam_convs]
            title_by_conv = {c["id"]: c.get("title") or "Group Chat" for c in fam_convs}
            parts = (
                supabase.table("conversation_participants")
                .select("conversation_id")
                .eq("user_id", current_user.id)
                .in_("conversation_id", conv_ids)
                .execute()
                .data
                or []
            )
            allowed_conv_ids = [p["conversation_id"] for p in parts]
            if allowed_conv_ids:
                msgs = (
                    supabase.table("messages")
                    .select("id, conversation_id, sender_id, content, created_at")
                    .in_("conversation_id", allowed_conv_ids)
                    .order("created_at", desc=True)
                    .limit(MAX_GAME_CONTEXT_MESSAGES)
                    .execute()
                    .data
                    or []
                )
                for row in reversed(msgs):
                    content = (row.get("content") or "").strip()
                    if not content:
                        continue
                    sender_name = profiles.get(row["sender_id"], {}).get("full_name") or "Member"
                    conv_title = title_by_conv.get(row["conversation_id"], "Group Chat")
                    authorized_messages.append(
                        CatchUpMessageInput(
                            id=row["id"],
                            sender_id=row["sender_id"],
                            sender_name=sender_name,
                            timestamp=row["created_at"],
                            text=f"[{conv_title}] {content}",
                        )
                    )
    except APIError:
        pass

    try:
        return await generate_who_knows_best_game(
            family_id=payload.family_id,
            family_name=fam["name"],
            family_kind=fam.get("kind") or "family",
            member_names=member_names,
            messages=authorized_messages,
            category=payload.category,
            difficulty=payload.difficulty,
            rounds=payload.rounds,
            estimated_duration_minutes=payload.estimated_duration_minutes,
            participant_count=payload.participant_count,
            host_personality=payload.host_personality,
            topic_hint=payload.topic_hint,
            avoid_titles=recent_titles,
            require_different_mechanic=payload.require_different_mechanic,
            preferences_summary=prefs_summary,
        )
    except SarvamConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except SarvamRateLimitError as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)) from exc
    except SarvamTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except (SarvamAPIError, SarvamMalformedResponseError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


@router.get("", response_model=list[GameSessionSummaryResponse])
async def list_game_sessions(
    family_id: str = Query(min_length=1, max_length=120),
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> list[GameSessionSummaryResponse]:
    """List game sessions belonging to an authorized family/group."""
    _require_family_member(supabase, family_id, current_user.id)
    try:
        sessions = (
            supabase.table("game_sessions")
            .select("*")
            .eq("family_id", family_id)
            .order("created_at", desc=True)
            .limit(30)
            .execute()
            .data
            or []
        )
        if not sessions:
            return []
        sids = [s["id"] for s in sessions]
        players_rows = (
            supabase.table("game_session_players")
            .select("session_id, user_id, status")
            .in_("session_id", sids)
            .execute()
            .data
            or []
        )
        by_sid: dict[str, list[dict]] = {}
        for pr in players_rows:
            by_sid.setdefault(pr["session_id"], []).append(pr)

        results: list[GameSessionSummaryResponse] = []
        for s in sessions:
            plist = by_sid.get(s["id"], [])
            joined_count = sum(1 for p in plist if p["status"] == "joined")
            my_row = next((p for p in plist if p["user_id"] == current_user.id), None)
            results.append(
                GameSessionSummaryResponse(
                    id=s["id"],
                    family_id=s["family_id"],
                    title=s["title"],
                    description=s.get("description") or "",
                    game_type=s.get("game_type") or "custom_ai_game",
                    category=s.get("category") or "social_bonding",
                    difficulty=s.get("difficulty") or "easy",
                    estimated_duration_minutes=int(s.get("estimated_duration_minutes") or 20),
                    host_personality=s.get("host_personality") or "energetic",
                    total_rounds=int(s.get("total_rounds", 0)),
                    min_players=int(s.get("min_players", 2)),
                    max_participants=int(s.get("max_participants") or 12),
                    current_round=int(s.get("current_round", 0)),
                    round_phase=s.get("round_phase") or "lobby",
                    status=s.get("status") or "lobby",
                    session_code=s.get("session_code"),
                    created_by=s["created_by"],
                    created_at=s.get("created_at"),
                    joined_count=joined_count,
                    player_count=len(plist),
                    my_status=my_row["status"] if my_row else None,
                )
            )
        return results
    except APIError as exc:
        _handle_game_db_error(exc)


@router.post("", response_model=GameSessionDetailResponse, status_code=status.HTTP_201_CREATED)
async def create_game_session(
    payload: GameSessionCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    """Persist a confirmed multiplayer game session, multi-mechanic rounds, and player invitations."""
    _require_family_member(supabase, payload.family_id, current_user.id)

    try:
        if payload.idempotency_key:
            existing = (
                supabase.table("game_sessions")
                .select("*")
                .eq("family_id", payload.family_id)
                .eq("idempotency_key", payload.idempotency_key)
                .limit(1)
                .execute()
            )
            if existing.data:
                return _build_session_detail(supabase, existing.data[0], current_user.id)

        unique_invited = list(dict.fromkeys([current_user.id, *payload.invited_user_ids]))
        fam_members = (
            supabase.table("family_members")
            .select("user_id")
            .eq("family_id", payload.family_id)
            .in_("user_id", unique_invited)
            .execute()
            .data
            or []
        )
        eligible_ids = {r["user_id"] for r in fam_members}
        if any(uid not in eligible_ids for uid in unique_invited):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="All invited players must be members of this family/group.",
            )

        session_insert: dict[str, object] = {
            "family_id": payload.family_id,
            "activity_id": payload.activity_id,
            "created_by": current_user.id,
            "title": payload.title.strip(),
            "description": payload.description.strip(),
            "game_type": payload.game_type,
            "category": payload.category,
            "difficulty": payload.difficulty,
            "estimated_duration_minutes": payload.estimated_duration_minutes,
            "max_participants": payload.max_participants,
            "participation_modes": payload.participation_modes,
            "objective": payload.objective,
            "winning_conditions": payload.winning_conditions,
            "scoring_model": payload.scoring_model,
            "materials": payload.materials,
            "host_personality": payload.host_personality,
            "visibility": payload.visibility,
            "session_code": _generate_session_code(),
            "instructions": payload.instructions,
            "rules": payload.rules,
            "total_rounds": len(payload.questions),
            "min_players": payload.min_players,
            "current_round": 0,
            "round_phase": "lobby",
            "status": "lobby",
        }
        if payload.idempotency_key:
            session_insert["idempotency_key"] = payload.idempotency_key

        try:
            created_session = supabase.table("game_sessions").insert(session_insert).execute().data[0]
        except APIError as exc:
            msg = str(exc)
            if "PGRST204" in msg or "42703" in msg:
                # Backward-compatible fallback if migration 012 hasn't been applied yet
                for col in (
                    "estimated_duration_minutes", "max_participants", "participation_modes",
                    "objective", "winning_conditions", "scoring_model", "materials",
                    "host_personality", "visibility", "session_code",
                ):
                    session_insert.pop(col, None)
                created_session = supabase.table("game_sessions").insert(session_insert).execute().data[0]
            else:
                raise

        sid = created_session["id"]
        now_iso = datetime.now(timezone.utc).isoformat()

        for uid in unique_invited:
            is_host = uid == current_user.id
            supabase.table("game_session_players").insert(
                {
                    "session_id": sid,
                    "user_id": uid,
                    "status": "joined" if is_host else "pending",
                    "is_ready": is_host,
                    "joined_at": now_iso if is_host else None,
                }
            ).execute()
            if is_host:
                supabase.table("game_scores").insert(
                    {
                        "session_id": sid,
                        "user_id": uid,
                        "score": 0,
                        "correct_count": 0,
                        "answered_count": 0,
                    }
                ).execute()

        for idx, q in enumerate(payload.questions, start=1):
            q_insert: dict[str, object] = {
                "session_id": sid,
                "round_number": idx,
                "round_title": q.round_title or f"Round {idx}",
                "instructions": q.instructions,
                "prompt": q.prompt.strip(),
                "response_type": q.response_type,
                "options": q.options,
                "correct_option_index": q.correct_option_index if q.correct_option_index is not None else 0,
                "explanation": q.explanation.strip(),
                "time_limit_seconds": q.time_limit_seconds,
                "hint": q.hint,
                "points": q.points,
            }
            try:
                supabase.table("game_questions").insert(q_insert).execute()
            except APIError as exc:
                msg = str(exc)
                if "PGRST204" in msg or "42703" in msg:
                    for col in ("round_title", "instructions", "response_type", "time_limit_seconds", "hint"):
                        q_insert.pop(col, None)
                    supabase.table("game_questions").insert(q_insert).execute()
                else:
                    raise

        return _build_session_detail(supabase, created_session, current_user.id)
    except APIError as exc:
        _handle_game_db_error(exc)


@router.get("/{session_id}", response_model=GameSessionDetailResponse)
async def get_game_session(
    session_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    session, _ = _load_session_and_require_member(supabase, session_id, current_user.id)
    return _build_session_detail(supabase, session, current_user.id)


@router.post("/{session_id}/respond", response_model=GameSessionDetailResponse)
async def respond_to_game(
    session_id: str,
    payload: GameRespondRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    """Allow an authorized family/group member to join or decline a game session."""
    session, _ = _load_session_and_require_member(supabase, session_id, current_user.id)
    if session["status"] in ("completed", "cancelled", "expired"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot join or decline a completed, cancelled, or expired game.",
        )

    existing = (
        supabase.table("game_session_players")
        .select("id, status")
        .eq("session_id", session_id)
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )

    if payload.action == "join":
        if session.get("visibility") == "invite_only" and not existing.data:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This game session is invite-only.",
            )
        joined_now = (
            supabase.table("game_session_players")
            .select("user_id")
            .eq("session_id", session_id)
            .eq("status", "joined")
            .execute()
            .data
            or []
        )
        max_p = int(session.get("max_participants") or 12)
        if not (existing.data and existing.data[0]["status"] == "joined") and len(joined_now) >= max_p:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"This game lobby is full ({max_p} players max).",
            )

    new_status = "joined" if payload.action == "join" else "declined"
    now_iso = datetime.now(timezone.utc).isoformat()
    if existing.data:
        (
            supabase.table("game_session_players")
            .update(
                {
                    "status": new_status,
                    "is_ready": payload.is_ready if new_status == "joined" else False,
                    "joined_at": now_iso if new_status == "joined" else None,
                }
            )
            .eq("session_id", session_id)
            .eq("user_id", current_user.id)
            .execute()
        )
    else:
        supabase.table("game_session_players").insert(
            {
                "session_id": session_id,
                "user_id": current_user.id,
                "status": new_status,
                "is_ready": payload.is_ready if new_status == "joined" else False,
                "joined_at": now_iso if new_status == "joined" else None,
            }
        ).execute()

    if new_status == "joined":
        score_existing = (
            supabase.table("game_scores")
            .select("id")
            .eq("session_id", session_id)
            .eq("user_id", current_user.id)
            .limit(1)
            .execute()
        )
        if not score_existing.data:
            supabase.table("game_scores").insert(
                {
                    "session_id": session_id,
                    "user_id": current_user.id,
                    "score": 0,
                    "correct_count": 0,
                    "answered_count": 0,
                }
            ).execute()

    return _build_session_detail(supabase, session, current_user.id)


@router.post("/{session_id}/leave", response_model=GameSessionDetailResponse)
async def leave_game_session(
    session_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    session, _ = _load_session_and_require_member(supabase, session_id, current_user.id)
    (
        supabase.table("game_session_players")
        .update({"status": "declined", "is_ready": False})
        .eq("session_id", session_id)
        .eq("user_id", current_user.id)
        .execute()
    )
    return _build_session_detail(supabase, session, current_user.id)


@router.post("/{session_id}/ready", response_model=GameSessionDetailResponse)
async def set_player_ready(
    session_id: str,
    payload: GameReadyRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    session, _ = _load_session_and_require_member(supabase, session_id, current_user.id)
    player_res = (
        supabase.table("game_session_players")
        .select("id, status")
        .eq("session_id", session_id)
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )
    if not player_res.data or player_res.data[0]["status"] != "joined":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Join the game lobby before updating readiness.",
        )
    (
        supabase.table("game_session_players")
        .update({"is_ready": payload.is_ready})
        .eq("session_id", session_id)
        .eq("user_id", current_user.id)
        .execute()
    )
    return _build_session_detail(supabase, session, current_user.id)


def _stamp_round_started(supabase: Client, session_id: str, round_number: int) -> None:
    try:
        (
            supabase.table("game_questions")
            .update({"round_started_at": datetime.now(timezone.utc).isoformat()})
            .eq("session_id", session_id)
            .eq("round_number", round_number)
            .execute()
        )
    except APIError:
        pass


@router.post("/{session_id}/start", response_model=GameSessionDetailResponse)
async def start_game_session(
    session_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    session, membership = _load_session_and_require_member(supabase, session_id, current_user.id)
    _require_host_or_admin(session, membership, current_user.id)

    if session["status"] != "lobby":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Game has already started or ended.")

    joined_rows = (
        supabase.table("game_session_players")
        .select("user_id")
        .eq("session_id", session_id)
        .eq("status", "joined")
        .execute()
        .data
        or []
    )
    if len(joined_rows) < int(session.get("min_players", 2)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"At least {session.get('min_players', 2)} joined players are required to start.",
        )

    updated = (
        supabase.table("game_sessions")
        .update({"status": "active", "round_phase": "question", "current_round": 1})
        .eq("id", session_id)
        .execute()
        .data[0]
    )
    _stamp_round_started(supabase, session_id, 1)
    return _build_session_detail(supabase, updated, current_user.id)


@router.post("/{session_id}/pause", response_model=GameSessionDetailResponse)
async def toggle_pause_game(
    session_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    session, membership = _load_session_and_require_member(supabase, session_id, current_user.id)
    _require_host_or_admin(session, membership, current_user.id)
    if session["status"] != "active":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only active games can be paused.")
    next_paused = not bool(session.get("is_paused", False))
    try:
        updated = (
            supabase.table("game_sessions")
            .update({"is_paused": next_paused})
            .eq("id", session_id)
            .execute()
            .data[0]
        )
    except APIError:
        updated = session
    return _build_session_detail(supabase, updated, current_user.id)


@router.post("/{session_id}/spin", response_model=GameSessionDetailResponse)
async def spin_game_wheel(
    session_id: str,
    payload: GameWheelSpinRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    """Choose one persistent, server-side random result per wheel round."""
    session, membership = _load_session_and_require_member(supabase, session_id, current_user.id)
    _require_host_or_admin(session, membership, current_user.id)
    if (session.get("game_type") != "spin_wheel_challenge" or session["status"] != "active"
            or session["round_phase"] != "question" or session.get("is_paused")):
        raise HTTPException(status_code=400, detail="The wheel is not ready to spin.")
    round_number = int(session["current_round"])
    questions = (supabase.table("game_questions").select("id").eq("session_id", session_id)
                 .eq("round_number", round_number).limit(1).execute().data or [])
    if not questions or questions[0]["id"] != payload.question_id:
        raise HTTPException(status_code=409, detail="The round has changed. Refresh the game.")
    try:
        supabase.table("game_wheel_spins").insert({
            "session_id": session_id, "round_number": round_number,
            "segment_index": secrets.randbelow(6), "created_by": current_user.id,
        }).execute()
    except APIError as exc:
        if getattr(exc, "code", None) != "23505":
            raise HTTPException(status_code=503, detail="Wheel storage is unavailable. Apply migration 016.") from exc
    # Updating the session also notifies existing Realtime subscribers.
    supabase.table("game_sessions").update({"updated_at": datetime.now(timezone.utc).isoformat()}).eq("id", session_id).execute()
    return _build_session_detail(supabase, session, current_user.id)


@router.post("/{session_id}/answer", response_model=GameSessionDetailResponse)
async def submit_game_answer(
    session_id: str,
    payload: GameSubmitAnswerRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    """Validate and score a player's multi-mechanic submission strictly on the server."""
    session, _ = _load_session_and_require_member(supabase, session_id, current_user.id)
    if session["status"] != "active" or session["round_phase"] != "question":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Submissions are only accepted during an active question/challenge phase.",
        )
    if session.get("is_paused"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Game is currently paused.")

    player_res = (
        supabase.table("game_session_players")
        .select("status")
        .eq("session_id", session_id)
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )
    if not player_res.data or player_res.data[0]["status"] != "joined":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only joined players can submit answers.",
        )

    q_res = (
        supabase.table("game_questions")
        .select("*")
        .eq("session_id", session_id)
        .eq("round_number", int(session["current_round"]))
        .limit(1)
        .execute()
    )
    if not q_res.data or q_res.data[0]["id"] != payload.question_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Question does not match the active round.",
        )
    q = q_res.data[0]
    rtype = q.get("response_type") or "multiple_choice"
    if session.get("game_type") == "spin_wheel_challenge":
        try:
            spin = (supabase.table("game_wheel_spins").select("segment_index")
                    .eq("session_id", session_id).eq("round_number", int(session["current_round"]))
                    .limit(1).execute().data or [])
        except APIError as exc:
            raise HTTPException(status_code=503, detail="Wheel storage is unavailable. Apply migration 016.") from exc
        if not spin:
            raise HTTPException(status_code=409, detail="Spin the wheel before submitting a response.")
    options = list(q.get("options") or [])

    if payload.selected_option_index is not None and options and payload.selected_option_index >= len(options):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Selected option index is out of range.",
        )

    dup_res = (
        supabase.table("game_answers")
        .select("id")
        .eq("question_id", q["id"])
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )
    if dup_res.data:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You have already submitted an answer for this round.",
        )

    # Server-authoritative scoring by interaction mechanic
    base_points = int(q.get("points", 100))
    is_correct = False
    points_awarded = 0

    if session.get("game_type") == "rock_paper_scissors":
        if payload.selected_option_index not in (0, 1, 2):
            raise HTTPException(status_code=422, detail="Choose rock, paper or scissors.")
        # Opponents' secret moves are scored together at reveal.
        is_correct = False
        points_awarded = 0
    elif rtype in ("multiple_choice", "guessing", "prediction") and options:
        if payload.selected_option_index is None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Select an option.")
        is_correct = payload.selected_option_index == int(q.get("correct_option_index") or 0)
        if is_correct:
            points_awarded = base_points
            rem = _compute_remaining_seconds(q, False)
            limit_s = q.get("time_limit_seconds")
            if rem is not None and isinstance(limit_s, int) and limit_s > 0:
                points_awarded += int(25 * (rem / limit_s))
    elif rtype in ("voting", "player_nomination"):
        is_correct = True
        points_awarded = max(50, base_points // 2)
    else:
        # creative_response, text_response, sequential_contribution, secret_answer, team_submission
        cleaned_text = (payload.response_text or "").strip()
        if not cleaned_text and payload.selected_option_index is None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Response text is required.")
        is_correct = True
        points_awarded = base_points

    ans_insert: dict[str, object] = {
        "session_id": session_id,
        "question_id": q["id"],
        "user_id": current_user.id,
        "selected_option_index": payload.selected_option_index,
        "response_text": payload.response_text.strip() if payload.response_text else None,
        "target_user_id": payload.target_user_id,
        "is_correct": is_correct,
        "points_awarded": points_awarded,
    }
    try:
        supabase.table("game_answers").insert(ans_insert).execute()
    except APIError as exc:
        if getattr(exc, "code", None) == "23505":
            raise HTTPException(status_code=409, detail="You have already submitted an answer for this round.") from exc
        msg = str(exc)
        if "PGRST204" in msg or "42703" in msg:
            for col in ("response_text", "target_user_id"):
                ans_insert.pop(col, None)
            if ans_insert["selected_option_index"] is None:
                ans_insert["selected_option_index"] = 0
            supabase.table("game_answers").insert(ans_insert).execute()
        else:
            raise

    score_res = (
        supabase.table("game_scores")
        .select("*")
        .eq("session_id", session_id)
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )
    if score_res.data:
        curr = score_res.data[0]
        (
            supabase.table("game_scores")
            .update(
                {
                    "score": int(curr.get("score", 0)) + points_awarded,
                    "correct_count": int(curr.get("correct_count", 0)) + (1 if is_correct else 0),
                    "answered_count": int(curr.get("answered_count", 0)) + 1,
                }
            )
            .eq("session_id", session_id)
            .eq("user_id", current_user.id)
            .execute()
        )
    else:
        supabase.table("game_scores").insert(
            {
                "session_id": session_id,
                "user_id": current_user.id,
                "score": points_awarded,
                "correct_count": 1 if is_correct else 0,
                "answered_count": 1,
            }
        ).execute()

    return _build_session_detail(supabase, session, current_user.id)


@router.post("/{session_id}/reveal", response_model=GameSessionDetailResponse)
async def reveal_round_answer(
    session_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    session, membership = _load_session_and_require_member(supabase, session_id, current_user.id)
    _require_host_or_admin(session, membership, current_user.id)
    if session["status"] == "active" and session["round_phase"] == "reveal" and session.get("game_type") == "rock_paper_scissors":
        _score_rock_paper_scissors(supabase, session)
        return _build_session_detail(supabase, session, current_user.id)
    if session["status"] != "active" or session["round_phase"] != "question":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Not in an active question phase.")

    updated = (
        supabase.table("game_sessions")
        .update({"round_phase": "reveal", "updated_at": datetime.now(timezone.utc).isoformat()})
        .eq("id", session_id)
        .execute()
        .data[0]
    )
    if updated.get("game_type") == "rock_paper_scissors":
        _score_rock_paper_scissors(supabase, updated)
    return _build_session_detail(supabase, updated, current_user.id)


def _score_rock_paper_scissors(supabase: Client, session: dict) -> None:
    """Recompute totals from persisted answers, making repeated reveals safe."""
    sid = session["id"]
    questions = (supabase.table("game_questions").select("*").eq("session_id", sid)
                 .eq("round_number", int(session["current_round"])).limit(1).execute().data or [])
    if not questions:
        return
    q = questions[0]
    answers = (supabase.table("game_answers").select("*").eq("question_id", q["id"]).execute().data or [])
    for answer in answers:
        move = answer.get("selected_option_index")
        points = rock_paper_scissors_points(
            move, [a["selected_option_index"] for a in answers if a["user_id"] != answer["user_id"]
                   and a.get("selected_option_index") in (0, 1, 2)], int(q.get("points", 100)),
        )
        supabase.table("game_answers").update({"points_awarded": points, "is_correct": points > 0}).eq("id", answer["id"]).execute()
    all_answers = (supabase.table("game_answers").select("*").eq("session_id", sid).execute().data or [])
    for uid in {a["user_id"] for a in all_answers}:
        mine = [a for a in all_answers if a["user_id"] == uid]
        supabase.table("game_scores").update({
            "score": sum(int(a.get("points_awarded") or 0) for a in mine),
            "correct_count": sum(bool(a.get("is_correct")) for a in mine),
            "answered_count": len(mine),
        }).eq("session_id", sid).eq("user_id", uid).execute()


@router.post("/{session_id}/next", response_model=GameSessionDetailResponse)
async def advance_to_next_round(
    session_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    session, membership = _load_session_and_require_member(supabase, session_id, current_user.id)
    _require_host_or_admin(session, membership, current_user.id)
    if session["status"] != "active":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Game is not active.")

    curr_round = int(session.get("current_round", 0))
    total_rounds = int(session.get("total_rounds", 0))
    if curr_round >= total_rounds:
        updates = {"status": "completed", "round_phase": "completed"}
    else:
        updates = {"current_round": curr_round + 1, "round_phase": "question"}

    updated = (
        supabase.table("game_sessions")
        .update(updates)
        .eq("id", session_id)
        .execute()
        .data[0]
    )
    if updated.get("round_phase") == "question":
        _stamp_round_started(supabase, session_id, int(updated["current_round"]))
    return _build_session_detail(supabase, updated, current_user.id)


@router.post("/{session_id}/cancel", response_model=GameSessionDetailResponse)
async def cancel_game_session(
    session_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    session, membership = _load_session_and_require_member(supabase, session_id, current_user.id)
    _require_host_or_admin(session, membership, current_user.id)
    updated = (
        supabase.table("game_sessions")
        .update({"status": "cancelled", "round_phase": "cancelled"})
        .eq("id", session_id)
        .execute()
        .data[0]
    )
    return _build_session_detail(supabase, updated, current_user.id)


@router.post("/{session_id}/rematch", response_model=GameSessionDetailResponse, status_code=status.HTTP_201_CREATED)
async def rematch_game_session(
    session_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    """Create a fresh lobby rematch using the same group, players, rules, and questions."""
    old_session, _ = _load_session_and_require_member(supabase, session_id, current_user.id)
    old_players = (
        supabase.table("game_session_players")
        .select("user_id")
        .eq("session_id", session_id)
        .execute()
        .data
        or []
    )
    old_questions = (
        supabase.table("game_questions")
        .select("*")
        .eq("session_id", session_id)
        .order("round_number")
        .execute()
        .data
        or []
    )
    if not old_questions:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot rematch a game with no rounds.",
        )

    session_insert: dict[str, object] = {
        "family_id": old_session["family_id"],
        "activity_id": old_session.get("activity_id"),
        "created_by": current_user.id,
        "title": old_session["title"],
        "description": old_session.get("description") or "",
        "game_type": old_session.get("game_type") or "who_knows_best",
        "category": old_session.get("category") or "bonding_game",
        "difficulty": old_session.get("difficulty") or "easy",
        "estimated_duration_minutes": old_session.get("estimated_duration_minutes") or 10,
        "max_participants": old_session.get("max_participants") or 12,
        "participation_modes": old_session.get("participation_modes") or ["in_person", "remote"],
        "objective": old_session.get("objective") or "",
        "winning_conditions": old_session.get("winning_conditions") or "",
        "scoring_model": old_session.get("scoring_model") or "points_per_round",
        "materials": old_session.get("materials") or [],
        "host_personality": old_session.get("host_personality") or "energetic",
        "visibility": old_session.get("visibility") or "group",
        "session_code": _generate_session_code(),
        "instructions": old_session.get("instructions") or [],
        "rules": old_session.get("rules") or [],
        "total_rounds": len(old_questions),
        "min_players": int(old_session.get("min_players") or 2),
        "current_round": 0,
        "round_phase": "lobby",
        "status": "lobby",
    }

    try:
        new_session = supabase.table("game_sessions").insert(session_insert).execute().data[0]
    except APIError as exc:
        if getattr(exc, "code", None) in ("PGRST204", "42703"):
            for col in (
                "estimated_duration_minutes", "max_participants", "participation_modes",
                "objective", "winning_conditions", "scoring_model", "materials",
                "host_personality", "visibility", "session_code",
            ):
                session_insert.pop(col, None)
            new_session = supabase.table("game_sessions").insert(session_insert).execute().data[0]
        else:
            _handle_game_db_error(exc)
            raise

    new_sid = new_session["id"]
    now_iso = datetime.now(timezone.utc).isoformat()
    player_ids = list(dict.fromkeys([current_user.id, *[p["user_id"] for p in old_players]]))
    for uid in player_ids:
        is_host = uid == current_user.id
        supabase.table("game_session_players").insert(
            {
                "session_id": new_sid,
                "user_id": uid,
                "status": "joined" if is_host else "pending",
                "is_ready": is_host,
                "joined_at": now_iso if is_host else None,
            }
        ).execute()
        if is_host:
            supabase.table("game_scores").insert(
                {
                    "session_id": new_sid,
                    "user_id": uid,
                    "score": 0,
                    "correct_count": 0,
                    "answered_count": 0,
                }
            ).execute()

    for idx, q in enumerate(old_questions, start=1):
        q_insert: dict[str, object] = {
            "session_id": new_sid,
            "round_number": idx,
            "round_title": q.get("round_title") or f"Round {idx}",
            "instructions": q.get("instructions") or "",
            "prompt": q["prompt"],
            "response_type": q.get("response_type") or "multiple_choice",
            "options": q.get("options") or [],
            "correct_option_index": q.get("correct_option_index") if q.get("correct_option_index") is not None else 0,
            "explanation": q.get("explanation") or "",
            "time_limit_seconds": q.get("time_limit_seconds"),
            "hint": q.get("hint"),
            "points": int(q.get("points") or 100),
        }
        try:
            supabase.table("game_questions").insert(q_insert).execute()
        except APIError as exc:
            if getattr(exc, "code", None) in ("PGRST204", "42703"):
                for col in ("round_title", "instructions", "response_type", "time_limit_seconds", "hint"):
                    q_insert.pop(col, None)
                supabase.table("game_questions").insert(q_insert).execute()
            else:
                raise

    return _build_session_detail(supabase, new_session, current_user.id)
