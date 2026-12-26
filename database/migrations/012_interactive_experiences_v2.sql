-- Complete Interactive Experience & Product Transformation (012)

-- 1. Persistent server-side assistant proposals (survives restarts & multi-worker deployments)
create table if not exists public.assistant_proposals (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references public.families(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    experience_type text not null,
    payload jsonb not null,
    idempotency_key text not null,
    executed_result jsonb,
    expires_at timestamptz not null,
    created_at timestamptz not null default now()
);

create index if not exists idx_assistant_proposals_user_expires
    on public.assistant_proposals(user_id, expires_at desc);

alter table public.assistant_proposals enable row level security;

drop policy if exists "Users can manage own assistant proposals" on public.assistant_proposals;
create policy "Users can manage own assistant proposals"
on public.assistant_proposals for all
using (auth.uid() = user_id and public.is_family_member(family_id))
with check (auth.uid() = user_id and public.is_family_member(family_id));

-- 2. Extend game_sessions with full game design & host metadata
alter table public.game_sessions
    add column if not exists estimated_duration_minutes int not null default 20,
    add column if not exists max_participants int not null default 12,
    add column if not exists participation_modes text[] not null default '{in_person,remote,hybrid}',
    add column if not exists objective text not null default '',
    add column if not exists winning_conditions text not null default '',
    add column if not exists scoring_model text not null default 'points',
    add column if not exists materials text[] not null default '{}',
    add column if not exists host_personality text not null default 'energetic',
    add column if not exists visibility text not null default 'family',
    add column if not exists is_paused boolean not null default false,
    add column if not exists expires_at timestamptz,
    add column if not exists session_code text;

-- 3. Extend game_questions to support multi-mechanic rounds & timers
alter table public.game_questions
    add column if not exists round_title text not null default '',
    add column if not exists instructions text not null default '',
    add column if not exists response_type text not null default 'multiple_choice',
    add column if not exists time_limit_seconds int,
    add column if not exists hint text,
    add column if not exists validation_rules jsonb not null default '{}'::jsonb,
    add column if not exists completion_criteria text not null default 'all_or_host',
    add column if not exists round_started_at timestamptz;

-- 4. Extend game_answers to support text, voting, nomination, and creative submissions
alter table public.game_answers
    alter column selected_option_index drop not null;

alter table public.game_answers
    add column if not exists response_text text,
    add column if not exists target_user_id uuid references public.profiles(id) on delete set null,
    add column if not exists submission_payload jsonb,
    add column if not exists bonus_points int not null default 0;

-- 5. Interactive activity contributions (voting, travel options, creative ideas, challenge completions)
create table if not exists public.activity_contributions (
    id uuid primary key default gen_random_uuid(),
    activity_id uuid not null references public.family_activities(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    contribution_type text not null default 'idea'
        check (contribution_type in ('idea', 'vote', 'travel_option', 'challenge_completion', 'discussion')),
    content text not null check (char_length(trim(content)) between 1 and 2000),
    option_label text,
    metadata jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);

create index if not exists idx_activity_contributions_activity
    on public.activity_contributions(activity_id, created_at asc);

alter table public.activity_contributions enable row level security;

drop policy if exists "Family members can view activity contributions" on public.activity_contributions;
create policy "Family members can view activity contributions"
on public.activity_contributions for select
using (
    exists (
        select 1 from public.family_activities a
        where a.id = activity_id and public.is_family_member(a.family_id)
    )
);

drop policy if exists "Family members can add activity contributions" on public.activity_contributions;
create policy "Family members can add activity contributions"
on public.activity_contributions for insert
with check (
    auth.uid() = user_id
    and exists (
        select 1 from public.family_activities a
        where a.id = activity_id and public.is_family_member(a.family_id)
    )
);

do $$
begin
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'activity_contributions') then
        alter publication supabase_realtime add table public.activity_contributions;
    end if;
end $$;

notify pgrst, 'reload schema';
