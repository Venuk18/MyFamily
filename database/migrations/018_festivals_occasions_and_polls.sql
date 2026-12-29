-- Migration 018: Family Occasions (birthdays/anniversaries), Deduplicated Reminder Events, and Interactive Polls
-- Safe and additive: preserves all existing tables, rows, and policies.

-- 1. User-provided family birthdays, anniversaries, and custom occasions
create table if not exists public.family_occasions (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references public.families(id) on delete cascade,
    title text not null check (char_length(trim(title)) between 1 and 120),
    occasion_type text not null default 'birthday'
        check (occasion_type in ('birthday', 'anniversary', 'custom')),
    person_name text,
    month int not null check (month between 1 and 12),
    day int not null check (day between 1 and 31),
    year int,
    reminder_days int[] not null default '{7,1,0}',
    created_by uuid not null references public.profiles(id) on delete cascade,
    created_at timestamptz not null default now()
);

create index if not exists idx_family_occasions_family on public.family_occasions(family_id, month, day);

-- 2. Deduplicated occasion reminder actions per user & family
create table if not exists public.occasion_reminder_events (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    family_id uuid not null references public.families(id) on delete cascade,
    occasion_key text not null,
    reminder_offset_days int not null default 0,
    status text not null check (status in ('shown', 'reminded_later', 'dismissed', 'acted')),
    snoozed_until timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id, family_id, occasion_key, reminder_offset_days)
);

create index if not exists idx_occasion_reminders_user_family
    on public.occasion_reminder_events(user_id, family_id, occasion_key);

drop trigger if exists trg_occasion_reminder_events_updated_at on public.occasion_reminder_events;
create trigger trg_occasion_reminder_events_updated_at
before update on public.occasion_reminder_events
for each row execute function public.set_updated_at();

-- 3. Real interactive family polls
create table if not exists public.family_polls (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references public.families(id) on delete cascade,
    conversation_id uuid references public.conversations(id) on delete set null,
    question text not null check (char_length(trim(question)) between 3 and 240),
    occasion_key text,
    status text not null default 'active' check (status in ('active', 'closed')),
    created_by uuid not null references public.profiles(id) on delete cascade,
    closes_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_family_polls_family on public.family_polls(family_id, created_at desc);

drop trigger if exists trg_family_polls_updated_at on public.family_polls;
create trigger trg_family_polls_updated_at
before update on public.family_polls
for each row execute function public.set_updated_at();

create table if not exists public.family_poll_options (
    id uuid primary key default gen_random_uuid(),
    poll_id uuid not null references public.family_polls(id) on delete cascade,
    label text not null check (char_length(trim(label)) between 1 and 120),
    sort_order int not null default 0
);

create index if not exists idx_family_poll_options_poll on public.family_poll_options(poll_id, sort_order);

create table if not exists public.family_poll_votes (
    id uuid primary key default gen_random_uuid(),
    poll_id uuid not null references public.family_polls(id) on delete cascade,
    option_id uuid not null references public.family_poll_options(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (poll_id, user_id)
);

create index if not exists idx_family_poll_votes_poll on public.family_poll_votes(poll_id);

drop trigger if exists trg_family_poll_votes_updated_at on public.family_poll_votes;
create trigger trg_family_poll_votes_updated_at
before update on public.family_poll_votes
for each row execute function public.set_updated_at();

-- 4. Row Level Security
alter table public.family_occasions enable row level security;
alter table public.occasion_reminder_events enable row level security;
alter table public.family_polls enable row level security;
alter table public.family_poll_options enable row level security;
alter table public.family_poll_votes enable row level security;

drop policy if exists "Family members can view family occasions" on public.family_occasions;
create policy "Family members can view family occasions"
on public.family_occasions for select
using (public.is_family_member(family_id));

drop policy if exists "Family members can create family occasions" on public.family_occasions;
create policy "Family members can create family occasions"
on public.family_occasions for insert
with check (public.is_family_member(family_id) and auth.uid() = created_by);

drop policy if exists "Creators or admins can modify family occasions" on public.family_occasions;
create policy "Creators or admins can modify family occasions"
on public.family_occasions for update
using (auth.uid() = created_by or public.is_family_admin(family_id));

drop policy if exists "Creators or admins can delete family occasions" on public.family_occasions;
create policy "Creators or admins can delete family occasions"
on public.family_occasions for delete
using (auth.uid() = created_by or public.is_family_admin(family_id));

drop policy if exists "Users manage their own occasion reminders" on public.occasion_reminder_events;
create policy "Users manage their own occasion reminders"
on public.occasion_reminder_events for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "Family members can view polls" on public.family_polls;
create policy "Family members can view polls"
on public.family_polls for select
using (public.is_family_member(family_id));

drop policy if exists "Family members can create polls" on public.family_polls;
create policy "Family members can create polls"
on public.family_polls for insert
with check (public.is_family_member(family_id) and auth.uid() = created_by);

drop policy if exists "Creators or admins can update polls" on public.family_polls;
create policy "Creators or admins can update polls"
on public.family_polls for update
using (auth.uid() = created_by or public.is_family_admin(family_id));

drop policy if exists "Family members can view poll options" on public.family_poll_options;
create policy "Family members can view poll options"
on public.family_poll_options for select
using (
    exists (
        select 1 from public.family_polls p
        where p.id = poll_id and public.is_family_member(p.family_id)
    )
);

drop policy if exists "Poll creators can insert options" on public.family_poll_options;
create policy "Poll creators can insert options"
on public.family_poll_options for insert
with check (
    exists (
        select 1 from public.family_polls p
        where p.id = poll_id and p.created_by = auth.uid()
    )
);

drop policy if exists "Family members can view poll votes" on public.family_poll_votes;
create policy "Family members can view poll votes"
on public.family_poll_votes for select
using (
    exists (
        select 1 from public.family_polls p
        where p.id = poll_id and public.is_family_member(p.family_id)
    )
);

drop policy if exists "Family members can cast their own vote" on public.family_poll_votes;
create policy "Family members can cast their own vote"
on public.family_poll_votes for insert
with check (
    auth.uid() = user_id
    and exists (
        select 1 from public.family_polls p
        where p.id = poll_id and public.is_family_member(p.family_id) and p.status = 'active'
    )
);

drop policy if exists "Family members can update their own vote" on public.family_poll_votes;
create policy "Family members can update their own vote"
on public.family_poll_votes for update
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

-- 5. Enable Supabase Realtime for live poll voting and family occasions
do $$
begin
    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'family_polls'
    ) then
        alter publication supabase_realtime add table public.family_polls;
    end if;
    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'family_poll_votes'
    ) then
        alter publication supabase_realtime add table public.family_poll_votes;
    end if;
    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'family_occasions'
    ) then
        alter publication supabase_realtime add table public.family_occasions;
    end if;
end $$;

notify pgrst, 'reload schema';
