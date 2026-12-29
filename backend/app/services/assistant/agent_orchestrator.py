from fastapi import HTTPException, status
from postgrest.exceptions import APIError
from supabase import Client

from app.auth import AuthenticatedUser
from app.schemas_catchup import (
    AssistantChatRequest,
    AssistantChatResponse,
    StoryProposal,
)
from app.schemas_games import GeneratedGamePreview
from app.services.assistant.context_retriever import AuthorizedGroupContext, retrieve_authorized_context
from app.services.assistant.experience_executor import (
    StoredProposal,
    execute_stored_proposal,
    get_authorized_proposal,
    store_proposal,
)
from app.services.assistant.experience_planner import plan_experience
from app.services.assistant.intent_classifier import classify_intent
from app.services.assistant.proactive_suggestions import evaluate_proactive_suggestion
from app.services.assistant.story_service import generate_story_draft
from app.services.catchup import answer_family_question
from app.services.games_ai import generate_who_knows_best_game
from app.services.sarvam import (
    SarvamAPIError,
    SarvamConfigError,
    SarvamMalformedResponseError,
    SarvamRateLimitError,
    SarvamTimeoutError,
    call_sarvam_chat,
)


def _list_user_audience_options(supabase: Client, user_id: str) -> list[dict]:
    try:
        memberships = (
            supabase.table("family_members")
            .select("family_id")
            .eq("user_id", user_id)
            .execute()
        ).data or []
        fids = [m["family_id"] for m in memberships]
        if not fids:
            return []
        fams = (
            supabase.table("families")
            .select("id, name, kind")
            .in_("id", fids)
            .execute()
        ).data or []
        all_members = (
            supabase.table("family_members")
            .select("family_id")
            .in_("family_id", fids)
            .execute()
        ).data or []
        counts: dict[str, int] = {}
        for r in all_members:
            counts[r["family_id"]] = counts.get(r["family_id"], 0) + 1
        return [
            {
                "id": f["id"],
                "name": f.get("name") or "Group",
                "kind": f.get("kind") or "family",
                "member_count": counts.get(f["id"], 1),
            }
            for f in fams
        ]
    except APIError:
        return []


def _map_sarvam_http_error(exc: Exception) -> HTTPException:
    if isinstance(exc, SarvamConfigError):
        return HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))
    if isinstance(exc, SarvamRateLimitError):
        return HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc))
    if isinstance(exc, SarvamTimeoutError):
        return HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc))
    if isinstance(exc, (SarvamAPIError, SarvamMalformedResponseError, ValueError)):
        return HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc))
    return HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Unexpected AI error.")


async def orchestrate_assistant_turn(
    supabase: Client,
    *,
    payload: AssistantChatRequest,
    current_user: AuthenticatedUser,
) -> AssistantChatResponse:
    """
    Central MyFamily Experience Agent orchestrator (Phase 4C):
    intent classification -> authorized context -> experience planning ->
    read/proposal/confirmed execution through existing domain APIs.
    Supports family-free general questions and conversational audience selection.
    """
    intent_info = classify_intent(payload.question, history=payload.history)

    # Family-free mode: let users start talking immediately without choosing a family dropdown!
    if not payload.family_id or not payload.family_id.strip():
        audience_options = _list_user_audience_options(supabase, current_user.id)
        needs_audience = intent_info.intent in (
            "game",
            "activity",
            "task",
            "group_coordination",
            "storytelling",
            "catchup",
        )
        if needs_audience:
            prompt_map = {
                "game": "Who would you like to play with?",
                "activity": "Who is this activity for?",
                "task": "Which group should this task belong to?",
                "group_coordination": "Who would you like to invite or coordinate with?",
                "storytelling": "Who should co-write this story with you?",
                "catchup": "Which group would you like to catch up on?",
            }
            ask_text = prompt_map.get(intent_info.intent, "Who would you like to do this with?")
            if not audience_options:
                ask_text = (
                    "I'd love to help set that up! You haven't joined a group yet — "
                    "create a family or friends group first, or join with an invite link."
                )
            return AssistantChatResponse(
                family_id="",
                family_name="MyFamily Companion",
                question=payload.question,
                reply=ask_text,
                found_in_family_data=False,
                intent=intent_info.intent,
                intent_confidence=intent_info.confidence,
                clarification_required=True,
                clarification_question=ask_text,
                audience_selection_required=bool(audience_options),
                audience_options=audience_options,
                experience_type=intent_info.experience_type,
                execution_status="clarification_needed",
                model_used="intent-classifier",
            )

        # General conversation without needing any group selected
        messages_prompt: list[dict[str, str]] = [
            {
                "role": "system",
                "content": (
                    "You are the friendly MyFamily Companion. Answer the user's general question "
                    "clearly, warmly, and concisely. You can also mention that they can ask you "
                    "to create a game, plan an activity, catch up on chats, or write a story anytime."
                ),
            }
        ]
        for turn in (payload.history or [])[-6:]:
            messages_prompt.append({"role": "user", "content": turn.question})
            messages_prompt.append({"role": "assistant", "content": turn.reply})
        messages_prompt.append({"role": "user", "content": payload.question})

        try:
            reply_text, model_used = await call_sarvam_chat(messages_prompt, temperature=0.5, max_tokens=900)
        except (SarvamConfigError, SarvamRateLimitError, SarvamTimeoutError, SarvamAPIError) as exc:
            raise _map_sarvam_http_error(exc) from exc

        return AssistantChatResponse(
            family_id="",
            family_name="MyFamily Companion",
            question=payload.question,
            reply=reply_text.strip(),
            found_in_family_data=False,
            suggested_followups=[
                "Create a family quiz",
                "Plan a weekend activity",
                "Start a collaborative story",
            ],
            intent=intent_info.intent,
            intent_confidence=intent_info.confidence,
            experience_type="general",
            execution_status="read_only",
            model_used=model_used,
        )

    ctx: AuthorizedGroupContext = retrieve_authorized_context(
        supabase,
        family_id=payload.family_id,
        user_id=current_user.id,
        intent_info=intent_info,
    )

    active_proposal: StoredProposal | None = None
    if payload.proposal_id:
        active_proposal = get_authorized_proposal(
            proposal_id=payload.proposal_id,
            user_id=current_user.id,
            family_id=payload.family_id,
            supabase=supabase,
        )

    plan = plan_experience(
        question=payload.question,
        intent_info=intent_info,
        history=payload.history,
        has_active_proposal=active_proposal is not None,
    )

    # 1. Clarification needed
    if plan.action_mode == "clarify" and plan.clarification_question:
        return AssistantChatResponse(
            family_id=ctx.family_id,
            family_name=ctx.family_name,
            question=payload.question,
            reply=plan.clarification_question,
            found_in_family_data=True,
            suggested_followups=[
                "Catch me up on recent chats",
                "Suggest a fun game for us",
                "Propose a best task",
            ],
            intent=plan.intent,
            intent_confidence=plan.confidence,
            clarification_required=True,
            clarification_question=plan.clarification_question,
            experience_type=plan.experience_type,
            execution_status="clarification_needed",
            model_used="intent-classifier",
        )

    # 2. Multi-turn confirmation of an existing server-side proposal
    if plan.action_mode == "execute_confirmed" and active_proposal is not None:
        exec_res = await execute_stored_proposal(
            supabase,
            proposal_id=active_proposal.proposal_id,
            current_user=current_user,
        )
        return AssistantChatResponse(
            family_id=ctx.family_id,
            family_name=ctx.family_name,
            question=payload.question,
            reply=exec_res.message,
            found_in_family_data=True,
            proposal_id=active_proposal.proposal_id,
            intent=plan.intent,
            intent_confidence=plan.confidence,
            experience_type=exec_res.experience_type,
            execution_status=exec_res.execution_status,
            navigation_target=exec_res.navigation_target,
            model_used="experience-executor",
        )

    # 3. Game preview generation (or modification of an active game preview)
    is_game_modify = (
        plan.action_mode == "modify_proposal"
        and active_proposal is not None
        and isinstance(active_proposal.payload, GeneratedGamePreview)
    )
    if plan.action_mode == "generate_game" or is_game_modify:
        prev_game: GeneratedGamePreview | None = (
            active_proposal.payload if is_game_modify and active_proposal else None
        )
        rounds = plan.requested_rounds or (prev_game.total_rounds if prev_game else 5)
        difficulty = plan.requested_difficulty or (prev_game.difficulty if prev_game else "easy")
        category = plan.requested_category or (prev_game.category if prev_game else "bonding_game")
        participant_count = plan.requested_group_size or (
            prev_game.max_participants if prev_game else None
        )
        avoid_titles = [prev_game.title] if prev_game and prev_game.title else []
        try:
            game_preview = await generate_who_knows_best_game(
                family_id=ctx.family_id,
                family_name=ctx.family_name,
                family_kind=ctx.family_kind,
                member_names=ctx.member_names,
                messages=ctx.messages,
                category=category,
                difficulty=difficulty,
                rounds=rounds,
                topic_hint=payload.question,
                avoid_titles=avoid_titles,
                require_different_mechanic=plan.require_different_mechanic,
                participant_count=participant_count,
                preferences_summary=ctx.preferences_summary,
                language=plan.requested_language,
                age_group=plan.requested_age_group,
            )
        except Exception as exc:
            raise _map_sarvam_http_error(exc) from exc

        pid = store_proposal(
            user_id=current_user.id,
            family_id=ctx.family_id,
            experience_type="game",
            payload=game_preview,
            supabase=supabase,
        )
        return AssistantChatResponse(
            family_id=ctx.family_id,
            family_name=ctx.family_name,
            question=payload.question,
            reply=(
                f"I have a fun game ready for {ctx.family_name}: {game_preview.title} "
                f"({game_preview.total_rounds} rounds, {game_preview.difficulty}, {game_preview.game_type}). "
                "Would you like me to create the game lobby so everyone can join?"
            ),
            found_in_family_data=True,
            proposal_id=pid,
            game_proposal=game_preview,
            suggested_followups=["Create it", "Try another game", "Make it harder"],
            intent=plan.intent,
            intent_confidence=plan.confidence,
            experience_type="game",
            available_actions=["confirm", "edit", "dismiss"],
            execution_status="proposal_ready",
            model_used=game_preview.model_used,
        )

    # 4. Collaborative Storytelling (new or continuation)
    is_story_modify = (
        plan.action_mode == "modify_proposal"
        and active_proposal is not None
        and isinstance(active_proposal.payload, StoryProposal)
    )
    if plan.action_mode == "generate_story" or is_story_modify:
        existing_story = None
        existing_chapters = None
        if "continue" in payload.question.lower() or "yesterday" in payload.question.lower():
            try:
                st_rows = (
                    supabase.table("family_stories")
                    .select("*")
                    .eq("family_id", ctx.family_id)
                    .eq("status", "active")
                    .order("created_at", desc=True)
                    .limit(1)
                    .execute()
                    .data
                    or []
                )
                if st_rows:
                    existing_story = st_rows[0]
                    existing_chapters = (
                        supabase.table("family_story_chapters")
                        .select("*")
                        .eq("story_id", existing_story["id"])
                        .order("chapter_number")
                        .execute()
                        .data
                        or []
                    )
            except APIError:
                pass
        try:
            story_prop = await generate_story_draft(
                family_name=ctx.family_name,
                family_kind=ctx.family_kind,
                question=payload.question,
                existing_story=existing_story,
                existing_chapters=existing_chapters,
            )
        except Exception as exc:
            raise _map_sarvam_http_error(exc) from exc

        pid = store_proposal(
            user_id=current_user.id,
            family_id=ctx.family_id,
            experience_type="story",
            payload=story_prop,
            supabase=supabase,
        )
        return AssistantChatResponse(
            family_id=ctx.family_id,
            family_name=ctx.family_name,
            question=payload.question,
            reply=(
                f"Here is Chapter {story_prop.chapter_number} of our fictional story "
                f"\"{story_prop.title}\":\n\n{story_prop.content}"
            ),
            found_in_family_data=True,
            proposal_id=pid,
            story_proposal=story_prop,
            suggested_followups=["Save this story", "Add an unexpected twist"],
            intent="storytelling",
            intent_confidence=plan.confidence,
            experience_type="story",
            available_actions=["confirm", "dismiss"],
            execution_status="proposal_ready",
            model_used="sarvam-105b-conversations",
        )

    # Resolve user's preferred language (explicit payload -> profile/metadata -> en-IN)
    from app.routes.profiles import get_user_preferred_language
    from app.services.sarvam import normalize_language_code

    effective_lang = (
        normalize_language_code(payload.output_language)
        if payload.output_language and payload.output_language.strip()
        else get_user_preferred_language(supabase, current_user.id)
    )

    # 5. Grounded Q&A, Catch-up, Activity Proposal, and Task Proposal
    try:
        ans = await answer_family_question(
            family_id=ctx.family_id,
            family_name=ctx.family_name,
            family_description=ctx.family_description,
            family_kind=ctx.family_kind,
            member_names=ctx.member_names,
            member_directory=ctx.member_directory,
            activities_summary=ctx.activities_summary,
            tasks_summary=ctx.tasks_summary,
            games_summary=ctx.games_summary,
            preferences_summary=ctx.preferences_summary,
            intent_hint=plan.intent,
            requested_group_size=plan.requested_group_size,
            valid_task_ids=ctx.valid_task_ids,
            user_name=current_user.full_name or current_user.email,
            question=payload.question,
            messages=ctx.messages,
            history=payload.history,
            timezone_name=payload.timezone,
            output_language=effective_lang,
        )
    except (SarvamConfigError, SarvamRateLimitError, SarvamTimeoutError, SarvamAPIError) as exc:
        raise _map_sarvam_http_error(exc) from exc

    pid: str | None = None
    available_actions: list[str] = []
    exec_status = "read_only"
    if ans.activity_proposal is not None:
        pid = store_proposal(
            user_id=current_user.id,
            family_id=ctx.family_id,
            experience_type="activity",
            payload=ans.activity_proposal,
            supabase=supabase,
        )
        available_actions = ["confirm", "edit", "dismiss"]
        exec_status = "proposal_ready"
    elif ans.task_proposal is not None:
        pid = store_proposal(
            user_id=current_user.id,
            family_id=ctx.family_id,
            experience_type="task",
            payload=ans.task_proposal,
            supabase=supabase,
        )
        available_actions = ["confirm", "edit", "dismiss"]
        exec_status = "proposal_ready"

    sources = [ctx.source_lookup[mid] for mid in ans.source_message_ids if mid in ctx.source_lookup]

    proactive_item = None
    if exec_status == "read_only" and ctx.preferences and ctx.preferences.proactive_enabled:
        proactive_res = evaluate_proactive_suggestion(
            supabase,
            user_id=current_user.id,
            family_id=ctx.family_id,
            timezone_name=payload.timezone,
            prefs=ctx.preferences,
        )
        proactive_item = proactive_res.suggestion

    return AssistantChatResponse(
        family_id=ctx.family_id,
        family_name=ctx.family_name,
        question=payload.question,
        reply=ans.reply,
        found_in_family_data=ans.found_in_family_data,
        source_message_ids=ans.source_message_ids,
        sources=sources,
        findings=ans.findings,
        proposal_id=pid,
        activity_proposal=ans.activity_proposal,
        task_proposal=ans.task_proposal,
        recommended_tasks=ans.recommended_tasks,
        suggested_followups=ans.suggested_followups,
        confidence_note=ans.confidence_note,
        intent=plan.intent,
        intent_confidence=plan.confidence,
        clarification_required=False,
        clarification_question=None,
        experience_type=plan.experience_type,
        available_actions=available_actions,
        execution_status=exec_status,
        proactive_suggestion=proactive_item,
        model_used=ans.model_used,
    )
