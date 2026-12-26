-- Phase 4C: Collaborative Family Storytelling

create table if not exists public.family_stories (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references public.families(id) on delete cascade,
    created_by uuid not null references public.profiles(id) on delete cascade,
    title text not null check (char_length(trim(title)) between 1 and 140),
    premise text not null default '',
    genre text not null default 'adventure',
    tone text not null default 'warm',
    status text not null default 'active'
        check (status in ('active', 'completed', 'archived')),
    idempotency_key text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists idx_family_stories_idempotency
    on public.family_stories(family_id, idempotency_key)
    where idempotency_key is not null;

create index if not exists idx_family_stories_family_created
    on public.family_stories(family_id, created_at desc);

create table if not exists public.family_story_chapters (
    id uuid primary key default gen_random_uuid(),
    story_id uuid not null references public.family_stories(id) on delete cascade,
    chapter_number int not null check (chapter_number >= 1),
    author_user_id uuid references public.profiles(id) on delete set null,
    is_ai_generated boolean not null default true,
    content text not null,
    twist_prompt text,
    created_at timestamptz not null default now(),
    unique (story_id, chapter_number)
);

create index if not exists idx_family_story_chapters_story
    on public.family_story_chapters(story_id, chapter_number);

drop trigger if exists trg_family_stories_updated_at on public.family_stories;
create trigger trg_family_stories_updated_at
before update on public.family_stories
for each row execute function public.set_updated_at();

alter table public.family_stories enable row level security;
alter table public.family_story_chapters enable row level security;

drop policy if exists "Family members can view family stories" on public.family_stories;
create policy "Family members can view family stories"
on public.family_stories for select
using (public.is_family_member(family_id));

drop policy if exists "Family members can create family stories" on public.family_stories;
create policy "Family members can create family stories"
on public.family_stories for insert
with check (public.is_family_member(family_id) and auth.uid() = created_by);

drop policy if exists "Family members can view story chapters" on public.family_story_chapters;
create policy "Family members can view story chapters"
on public.family_story_chapters for select
using (
    exists (
        select 1 from public.family_stories fs
        where fs.id = story_id and public.is_family_member(fs.family_id)
    )
);

drop policy if exists "Family members can contribute story chapters" on public.family_story_chapters;
create policy "Family members can contribute story chapters"
on public.family_story_chapters for insert
with check (
    exists (
        select 1 from public.family_stories fs
        where fs.id = story_id and public.is_family_member(fs.family_id)
    )
);

do $$
begin
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'family_stories') then
        alter publication supabase_realtime add table public.family_stories;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'family_story_chapters') then
        alter publication supabase_realtime add table public.family_story_chapters;
    end if;
end $$;

notify pgrst, 'reload schema';
