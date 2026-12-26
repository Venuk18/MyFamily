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
    GeneratedGamePreview,
)
from app.services.games_ai import MAX_GAME_CONTEXT_MESSAGES, generate_who_knows_best_game
from app.services.sarvam import (
    SarvamAPIError,
    SarvamConfigError,
    SarvamMalformedResponseError,
    SarvamRateLimitError,
    SarvamTimeoutError,
)
from app.supabase_client import get_supabase_admin

router = APIRouter(prefix="/api/v1/games", tags=["games"])


def _handle_game_db_error(exc: APIError) -> None:
    msg = str(exc)
    if "game_sessions" in msg or "PGRST205" in msg or "42P01" in msg:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Multiplayer game tables are not initialized. Apply migration 009_multiplayer_games.sql.",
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

    # Sort leaderboard descending by score, then correct_count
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
    current_q_row = next(
        (q for q in questions_rows if int(q["round_number"]) == current_round),
        None,
    )

    current_question: GameQuestionPublicResponse | None = None
    my_answer_idx: int | None = None
    answered_user_ids: list[str] = []
    round_answers: list[GameAnswerRevealItem] = []

    if current_q_row is not None:
        reveal_allowed = round_phase in ("reveal", "completed")
        current_question = GameQuestionPublicResponse(
            id=current_q_row["id"],
            round_number=int(current_q_row["round_number"]),
            prompt=current_q_row["prompt"],
            options=list(current_q_row.get("options") or []),
            points=int(current_q_row.get("points", 100)),
            correct_option_index=int(current_q_row["correct_option_index"]) if reveal_allowed else None,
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
                my_answer_idx = int(a["selected_option_index"])
        if reveal_allowed:
            round_answers = [
                GameAnswerRevealItem(
                    user_id=a["user_id"],
                    full_name=(profiles.get(a["user_id"], {}).get("full_name") or "Member"),
                    selected_option_index=int(a["selected_option_index"]),
                    is_correct=bool(a["is_correct"]),
                    points_awarded=int(a.get("points_awarded", 0)),
                )
                for a in ans_rows
            ]

    return GameSessionDetailResponse(
        id=sid,
        family_id=session["family_id"],
        family_name=family_name,
        activity_id=session.get("activity_id"),
        title=session["title"],
        description=session.get("description") or "",
        game_type=session.get("game_type") or "who_knows_best",
        category=session.get("category") or "bonding_game",
        difficulty=session.get("difficulty") or "easy",
        instructions=list(session.get("instructions") or []),
        rules=list(session.get("rules") or []),
        total_rounds=int(session.get("total_rounds", len(questions_rows))),
        min_players=int(session.get("min_players", 2)),
        current_round=current_round,
        round_phase=round_phase,
        status=session.get("status") or "lobby",
        created_by=session["created_by"],
        created_at=session.get("created_at"),
        players=players,
        current_question=current_question,
        my_answer_option_index=my_answer_idx,
        answered_user_ids=answered_user_ids,
        round_answers=round_answers,
        leaderboard=leaderboard,
        winners=winners,
    )


@router.post("/generate", response_model=GeneratedGamePreview)
async def generate_game_preview(
    payload: GameGenerateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GeneratedGamePreview:
    """Generate a personalized 'Who Knows the Group Best?' game preview without writing to DB."""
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
            topic_hint=payload.topic_hint,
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
                    category=s.get("category") or "bonding_game",
                    difficulty=s.get("difficulty") or "easy",
                    total_rounds=int(s.get("total_rounds", 0)),
                    min_players=int(s.get("min_players", 2)),
                    current_round=int(s.get("current_round", 0)),
                    round_phase=s.get("round_phase") or "lobby",
                    status=s.get("status") or "lobby",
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
    """Persist a confirmed multiplayer game session, questions, and initial player invitations."""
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
            "game_type": "who_knows_best",
            "category": payload.category,
            "difficulty": payload.difficulty,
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

        created_session = supabase.table("game_sessions").insert(session_insert).execute().data[0]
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
            supabase.table("game_questions").insert(
                {
                    "session_id": sid,
                    "round_number": idx,
                    "prompt": q.prompt.strip(),
                    "options": q.options,
                    "correct_option_index": q.correct_option_index,
                    "explanation": q.explanation.strip(),
                    "points": q.points,
                }
            ).execute()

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
    if session["status"] in ("completed", "cancelled"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot join or decline a completed or cancelled game.",
        )

    new_status = "joined" if payload.action == "join" else "declined"
    now_iso = datetime.now(timezone.utc).isoformat()
    existing = (
        supabase.table("game_session_players")
        .select("id")
        .eq("session_id", session_id)
        .eq("user_id", current_user.id)
        .limit(1)
        .execute()
    )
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
    return _build_session_detail(supabase, updated, current_user.id)


@router.post("/{session_id}/answer", response_model=GameSessionDetailResponse)
async def submit_game_answer(
    session_id: str,
    payload: GameSubmitAnswerRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    supabase: Client = Depends(get_supabase_admin),
) -> GameSessionDetailResponse:
    """Validate and score a player's answer strictly on the server."""
    session, _ = _load_session_and_require_member(supabase, session_id, current_user.id)
    if session["status"] != "active" or session["round_phase"] != "question":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Answers can only be submitted during an active question phase.",
        )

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
    options = list(q.get("options") or [])
    if payload.selected_option_index >= len(options):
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

    is_correct = payload.selected_option_index == int(q["correct_option_index"])
    points_awarded = int(q.get("points", 100)) if is_correct else 0

    supabase.table("game_answers").insert(
        {
            "session_id": session_id,
            "question_id": q["id"],
            "user_id": current_user.id,
            "selected_option_index": payload.selected_option_index,
            "is_correct": is_correct,
            "points_awarded": points_awarded,
        }
    ).execute()

    # Server-side score update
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
    if session["status"] != "active" or session["round_phase"] != "question":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Not in an active question phase.")

    updated = (
        supabase.table("game_sessions")
        .update({"round_phase": "reveal"})
        .eq("id", session_id)
        .execute()
        .data[0]
    )
    return _build_session_detail(supabase, updated, current_user.id)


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
