-- Stage 3: First Real Multiplayer Game ("Who Knows the Group Best?")

-- 1. Game sessions
create table if not exists public.game_sessions (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references public.families(id) on delete cascade,
    activity_id uuid references public.family_activities(id) on delete set null,
    created_by uuid not null references public.profiles(id) on delete cascade,
    title text not null check (char_length(trim(title)) between 1 and 140),
    description text not null default '',
    game_type text not null default 'who_knows_best',
    category text not null default 'bonding_game',
    difficulty text not null default 'easy'
        check (difficulty in ('easy', 'medium', 'challenging')),
    instructions jsonb not null default '[]'::jsonb,
    rules jsonb not null default '[]'::jsonb,
    total_rounds int not null check (total_rounds between 1 and 20),
    min_players int not null default 2 check (min_players between 1 and 50),
    current_round int not null default 0 check (current_round >= 0),
    round_phase text not null default 'lobby'
        check (round_phase in ('lobby', 'question', 'reveal', 'completed', 'cancelled')),
    status text not null default 'lobby'
        check (status in ('lobby', 'active', 'completed', 'cancelled')),
    idempotency_key text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists idx_game_sessions_idempotency
    on public.game_sessions(family_id, idempotency_key)
    where idempotency_key is not null;

create index if not exists idx_game_sessions_family_created
    on public.game_sessions(family_id, created_at desc);

-- 2. Game session players (invitations + readiness)
create table if not exists public.game_session_players (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null references public.game_sessions(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    status text not null default 'pending'
        check (status in ('pending', 'joined', 'declined')),
    is_ready boolean not null default false,
    joined_at timestamptz,
    created_at timestamptz not null default now(),
    unique (session_id, user_id)
);

create index if not exists idx_game_players_session
    on public.game_session_players(session_id);

-- 3. Game questions
create table if not exists public.game_questions (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null references public.game_sessions(id) on delete cascade,
    round_number int not null check (round_number >= 1),
    prompt text not null,
    options jsonb not null,
    correct_option_index int not null check (correct_option_index >= 0),
    explanation text not null default '',
    points int not null default 100 check (points > 0),
    unique (session_id, round_number)
);

create index if not exists idx_game_questions_session_round
    on public.game_questions(session_id, round_number);

-- 4. Game answers
create table if not exists public.game_answers (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null references public.game_sessions(id) on delete cascade,
    question_id uuid not null references public.game_questions(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    selected_option_index int not null check (selected_option_index >= 0),
    is_correct boolean not null default false,
    points_awarded int not null default 0 check (points_awarded >= 0),
    submitted_at timestamptz not null default now(),
    unique (question_id, user_id)
);

create index if not exists idx_game_answers_session_question
    on public.game_answers(session_id, question_id);

-- 5. Game scores (server-calculated leaderboard)
create table if not exists public.game_scores (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null references public.game_sessions(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    score int not null default 0 check (score >= 0),
    correct_count int not null default 0 check (correct_count >= 0),
    answered_count int not null default 0 check (answered_count >= 0),
    updated_at timestamptz not null default now(),
    unique (session_id, user_id)
);

create index if not exists idx_game_scores_session_score
    on public.game_scores(session_id, score desc);

-- Triggers
drop trigger if exists trg_game_sessions_updated_at on public.game_sessions;
create trigger trg_game_sessions_updated_at
before update on public.game_sessions
for each row execute function public.set_updated_at();

drop trigger if exists trg_game_scores_updated_at on public.game_scores;
create trigger trg_game_scores_updated_at
before update on public.game_scores
for each row execute function public.set_updated_at();

-- Row Level Security
alter table public.game_sessions enable row level security;
alter table public.game_session_players enable row level security;
alter table public.game_questions enable row level security;
alter table public.game_answers enable row level security;
alter table public.game_scores enable row level security;

drop policy if exists "Family members can view game sessions" on public.game_sessions;
create policy "Family members can view game sessions"
on public.game_sessions for select
using (public.is_family_member(family_id));

drop policy if exists "Family members can create game sessions" on public.game_sessions;
create policy "Family members can create game sessions"
on public.game_sessions for insert
with check (public.is_family_member(family_id) and auth.uid() = created_by);

drop policy if exists "Host or family admin can update game sessions" on public.game_sessions;
create policy "Host or family admin can update game sessions"
on public.game_sessions for update
using (auth.uid() = created_by or public.is_family_admin(family_id))
with check (auth.uid() = created_by or public.is_family_admin(family_id));

drop policy if exists "Family members can view game players" on public.game_session_players;
create policy "Family members can view game players"
on public.game_session_players for select
using (
    exists (
        select 1 from public.game_sessions gs
        where gs.id = session_id and public.is_family_member(gs.family_id)
    )
);

drop policy if exists "Family members can view game questions" on public.game_questions;
create policy "Family members can view game questions"
on public.game_questions for select
using (
    exists (
        select 1 from public.game_sessions gs
        where gs.id = session_id and public.is_family_member(gs.family_id)
    )
);

drop policy if exists "Family members can view game answers" on public.game_answers;
create policy "Family members can view game answers"
on public.game_answers for select
using (
    exists (
        select 1 from public.game_sessions gs
        where gs.id = session_id and public.is_family_member(gs.family_id)
    )
);

drop policy if exists "Family members can view game scores" on public.game_scores;
create policy "Family members can view game scores"
on public.game_scores for select
using (
    exists (
        select 1 from public.game_sessions gs
        where gs.id = session_id and public.is_family_member(gs.family_id)
    )
);

-- Realtime publication
do $$
begin
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_sessions') then
        alter publication supabase_realtime add table public.game_sessions;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_session_players') then
        alter publication supabase_realtime add table public.game_session_players;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_answers') then
        alter publication supabase_realtime add table public.game_answers;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_scores') then
        alter publication supabase_realtime add table public.game_scores;
    end if;
end $$;

notify pgrst, 'reload schema';
