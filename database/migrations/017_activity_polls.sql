-- Shared activity polls, with one editable vote per family member.
create table if not exists public.activity_polls (
    id uuid primary key default gen_random_uuid(),
    activity_id uuid not null references public.family_activities(id) on delete cascade,
    kind text not null check (kind in ('date', 'location')),
    question text not null,
    options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 6),
    created_by uuid not null references public.profiles(id),
    created_at timestamptz not null default now()
);
create table if not exists public.activity_poll_votes (
    poll_id uuid not null references public.activity_polls(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    option_index integer not null check (option_index between 0 and 5),
    primary key (poll_id, user_id)
);
alter table public.activity_polls enable row level security;
alter table public.activity_poll_votes enable row level security;
drop policy if exists "Family reads activity polls" on public.activity_polls;
create policy "Family reads activity polls" on public.activity_polls for select using (
    exists (select 1 from public.family_activities a where a.id = activity_id and public.is_family_member(a.family_id))
);
drop policy if exists "Family reads activity poll votes" on public.activity_poll_votes;
create policy "Family reads activity poll votes" on public.activity_poll_votes for select using (
    exists (select 1 from public.activity_polls p join public.family_activities a on a.id = p.activity_id
            where p.id = poll_id and public.is_family_member(a.family_id))
);
notify pgrst, 'reload schema';
