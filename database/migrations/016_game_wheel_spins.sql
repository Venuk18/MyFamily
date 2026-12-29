-- One server-authoritative wheel result per round. Existing games remain unchanged.
create table if not exists public.game_wheel_spins (
    session_id uuid not null references public.game_sessions(id) on delete cascade,
    round_number integer not null check (round_number between 1 and 20),
    segment_index integer not null check (segment_index between 0 and 5),
    created_by uuid not null references public.profiles(id),
    created_at timestamptz not null default now(),
    primary key (session_id, round_number)
);
alter table public.game_wheel_spins enable row level security;
drop policy if exists "Family can read wheel spins" on public.game_wheel_spins;
create policy "Family can read wheel spins" on public.game_wheel_spins for select using (
    exists (select 1 from public.game_sessions s
            where s.id = session_id and public.is_family_member(s.family_id))
);
notify pgrst, 'reload schema';
