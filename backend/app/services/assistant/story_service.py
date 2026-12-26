from fastapi import HTTPException, status
from postgrest.exceptions import APIError
from supabase import Client

from app.routes.activities import _require_family_member
from app.schemas_catchup import (
    StoryChapterResponse,
    StoryContributeRequest,
    StoryProposal,
    StoryResponse,
)
from app.services.catchup import _sanitize_ai_text
from app.services.sarvam import call_sarvam_chat, call_sarvam_json_with_retry


def _handle_story_db_error(exc: APIError) -> None:
    msg = str(exc)
    if "family_stories" in msg or "PGRST205" in msg or "42P01" in msg:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Story tables are not initialized. Apply migration 010_collaborative_stories.sql.",
        ) from exc
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Story database operation failed.",
    ) from exc


async def generate_story_draft(
    *,
    family_name: str,
    family_kind: str,
    question: str,
    existing_story: dict | None = None,
    existing_chapters: list[dict] | None = None,
) -> StoryProposal:
    """
    Generate a fictional collaborative story chapter or continuation using Sarvam AI.
    Never fabricates real memories or attributes invented events to real people.
    """
    is_continue = existing_story is not None
    prev_text = ""
    next_chapter = 1
    if is_continue and existing_chapters:
        next_chapter = len(existing_chapters) + 1
        prev_text = "\n\n".join(
            f"Chapter {c['chapter_number']}: {c['content']}" for c in existing_chapters[-3:]
        )

    system_prompt = (
        f"You are a warm, imaginative storyteller for '{family_name}' ({family_kind} group).\n"
        "RULES:\n"
        "1. Write an engaging, playful FICTIONAL story (or continuation) suitable for all ages.\n"
        "2. Clearly keep it fictional: NEVER fabricate real family memories or attribute invented actions to real members.\n"
        "3. Include a gentle collaborative hook or optional twist prompt at the end so members can add Chapter "
        f"{next_chapter + 1}.\n"
        "4. Respond with ONLY a single valid JSON object:\n"
        "{\n"
        '  "title": "Story Title",\n'
        '  "premise": "One-sentence premise",\n'
        '  "genre": "adventure|comedy|mystery|fantasy|heartwarming",\n'
        '  "tone": "warm|playful|whimsical|suspenseful",\n'
        '  "content": "Chapter narrative text (2-3 engaging paragraphs)",\n'
        '  "twist_prompt": "Optional prompt for the next member twist"\n'
        "}"
    )

    user_prompt = (
        f"Request: {question.strip()}\n"
        + (
            f"Continuing Story: {existing_story['title']} ({existing_story.get('genre', 'adventure')})\n"
            f"Previous Chapters:\n{prev_text}"
            if is_continue
            else "Create Chapter 1 of a new collaborative story."
        )
    )

    parsed, _ = await call_sarvam_json_with_retry(
        [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        temperature=0.6,
        max_tokens=1600,
        chat_fn=call_sarvam_chat,
    )

    content = _sanitize_ai_text(str(parsed.get("content") or ""))
    if not content:
        raise ValueError("AI did not return story content.")

    return StoryProposal(
        action="continue" if is_continue else "create",
        story_id=existing_story["id"] if is_continue else None,
        title=_sanitize_ai_text(
            str(parsed.get("title") or (existing_story["title"] if is_continue else "Our Group Adventure"))
        )[:140],
        premise=_sanitize_ai_text(str(parsed.get("premise") or (existing_story.get("premise", "") if is_continue else "")))[:400],
        genre=_sanitize_ai_text(str(parsed.get("genre") or (existing_story.get("genre", "adventure") if is_continue else "adventure")))[:40],
        tone=_sanitize_ai_text(str(parsed.get("tone") or (existing_story.get("tone", "warm") if is_continue else "warm")))[:40],
        chapter_number=next_chapter,
        content=content[:3000],
        twist_prompt=_sanitize_ai_text(str(parsed.get("twist_prompt") or ""))[:240] or None,
        is_fictional=True,
        ready_to_confirm=True,
    )


def _hydrate_story(supabase: Client, story: dict) -> StoryResponse:
    chapters_rows = (
        supabase.table("family_story_chapters")
        .select("*")
        .eq("story_id", story["id"])
        .order("chapter_number")
        .execute()
        .data
        or []
    )
    author_ids = [c["author_user_id"] for c in chapters_rows if c.get("author_user_id")]
    names: dict[str, str] = {}
    if author_ids:
        profs = (
            supabase.table("profiles")
            .select("id, full_name")
            .in_("id", list(dict.fromkeys(author_ids)))
            .execute()
            .data
            or []
        )
        names = {p["id"]: (p.get("full_name") or "Member") for p in profs}

    return StoryResponse(
        id=story["id"],
        family_id=story["family_id"],
        title=story["title"],
        premise=story.get("premise") or "",
        genre=story.get("genre") or "adventure",
        tone=story.get("tone") or "warm",
        status=story.get("status") or "active",
        created_by=story["created_by"],
        created_at=story.get("created_at"),
        chapters=[
            StoryChapterResponse(
                id=c["id"],
                chapter_number=int(c["chapter_number"]),
                author_user_id=c.get("author_user_id"),
                author_name=(
                    names.get(c["author_user_id"], "Member")
                    if c.get("author_user_id")
                    else "AI Storyteller"
                ),
                is_ai_generated=bool(c.get("is_ai_generated", True)),
                content=c["content"],
                twist_prompt=c.get("twist_prompt"),
                created_at=c.get("created_at"),
            )
            for c in chapters_rows
        ],
    )


def list_family_stories(supabase: Client, *, family_id: str, user_id: str) -> list[StoryResponse]:
    _require_family_member(supabase, family_id, user_id)
    try:
        rows = (
            supabase.table("family_stories")
            .select("*")
            .eq("family_id", family_id)
            .order("created_at", desc=True)
            .limit(20)
            .execute()
            .data
            or []
        )
        return [_hydrate_story(supabase, s) for s in rows]
    except APIError as exc:
        _handle_story_db_error(exc)


def save_story_proposal(
    supabase: Client,
    *,
    family_id: str,
    user_id: str,
    proposal: StoryProposal,
    idempotency_key: str | None = None,
) -> StoryResponse:
    _require_family_member(supabase, family_id, user_id)
    try:
        if proposal.action == "continue" and proposal.story_id:
            story_res = (
                supabase.table("family_stories")
                .select("*")
                .eq("id", proposal.story_id)
                .eq("family_id", family_id)
                .limit(1)
                .execute()
            )
            if not story_res.data:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Story not found.")
            story = story_res.data[0]
            existing_ch = (
                supabase.table("family_story_chapters")
                .select("chapter_number")
                .eq("story_id", story["id"])
                .execute()
                .data
                or []
            )
            next_num = max((int(c["chapter_number"]) for c in existing_ch), default=0) + 1
            supabase.table("family_story_chapters").insert(
                {
                    "story_id": story["id"],
                    "chapter_number": next_num,
                    "author_user_id": None,
                    "is_ai_generated": True,
                    "content": proposal.content,
                    "twist_prompt": proposal.twist_prompt,
                }
            ).execute()
            return _hydrate_story(supabase, story)

        if idempotency_key:
            existing = (
                supabase.table("family_stories")
                .select("*")
                .eq("family_id", family_id)
                .eq("idempotency_key", idempotency_key)
                .limit(1)
                .execute()
            )
            if existing.data:
                return _hydrate_story(supabase, existing.data[0])

        insert_data: dict[str, object] = {
            "family_id": family_id,
            "created_by": user_id,
            "title": proposal.title.strip()[:140],
            "premise": proposal.premise.strip(),
            "genre": proposal.genre,
            "tone": proposal.tone,
            "status": "active",
        }
        if idempotency_key:
            insert_data["idempotency_key"] = idempotency_key

        created = supabase.table("family_stories").insert(insert_data).execute().data[0]
        supabase.table("family_story_chapters").insert(
            {
                "story_id": created["id"],
                "chapter_number": 1,
                "author_user_id": None,
                "is_ai_generated": True,
                "content": proposal.content,
                "twist_prompt": proposal.twist_prompt,
            }
        ).execute()
        return _hydrate_story(supabase, created)
    except APIError as exc:
        _handle_story_db_error(exc)


async def contribute_to_story(
    supabase: Client,
    *,
    story_id: str,
    user_id: str,
    payload: StoryContributeRequest,
) -> StoryResponse:
    try:
        story_res = (
            supabase.table("family_stories")
            .select("*")
            .eq("id", story_id)
            .limit(1)
            .execute()
        )
    except APIError as exc:
        _handle_story_db_error(exc)
    if not story_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Story not found.")
    story = story_res.data[0]
    _require_family_member(supabase, story["family_id"], user_id)

    try:
        existing_ch = (
            supabase.table("family_story_chapters")
            .select("*")
            .eq("story_id", story_id)
            .order("chapter_number")
            .execute()
            .data
            or []
        )
        next_num = max((int(c["chapter_number"]) for c in existing_ch), default=0) + 1
        supabase.table("family_story_chapters").insert(
            {
                "story_id": story_id,
                "chapter_number": next_num,
                "author_user_id": user_id,
                "is_ai_generated": False,
                "content": payload.content.strip(),
                "twist_prompt": payload.twist_prompt.strip() if payload.twist_prompt else None,
            }
        ).execute()

        if payload.generate_ai_continuation:
            fam_res = supabase.table("families").select("name, kind").eq("id", story["family_id"]).limit(1).execute()
            fam = fam_res.data[0] if fam_res.data else {"name": "Group", "kind": "family"}
            updated_ch = (
                supabase.table("family_story_chapters")
                .select("*")
                .eq("story_id", story_id)
                .order("chapter_number")
                .execute()
                .data
                or []
            )
            ai_next = await generate_story_draft(
                family_name=fam["name"],
                family_kind=fam.get("kind") or "family",
                question=payload.twist_prompt or "Continue this story with a fun twist.",
                existing_story=story,
                existing_chapters=updated_ch,
            )
            supabase.table("family_story_chapters").insert(
                {
                    "story_id": story_id,
                    "chapter_number": next_num + 1,
                    "author_user_id": None,
                    "is_ai_generated": True,
                    "content": ai_next.content,
                    "twist_prompt": ai_next.twist_prompt,
                }
            ).execute()

        return _hydrate_story(supabase, story)
    except APIError as exc:
        _handle_story_db_error(exc)
