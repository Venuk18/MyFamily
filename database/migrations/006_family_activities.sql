-- Milestone 2 (Family AI Assistant): Family Activities & Participants with RLS and Realtime

-- 1. Family activities
create table if not exists public.family_activities (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references public.families(id) on delete cascade,
    title text not null check (char_length(trim(title)) between 1 and 120),
    description text not null default '',
    category text not null default 'general'
        check (category in ('birthday', 'dinner', 'outing', 'trip', 'celebration', 'meeting', 'picnic', 'general')),
    activity_date date not null,
    start_time time,
    end_time time,
    location text,
    status text not null default 'proposed'
        check (status in ('proposed', 'confirmed', 'cancelled', 'completed')),
    created_by uuid not null references public.profiles(id) on delete cascade,
    idempotency_key text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists idx_family_activities_idempotency
    on public.family_activities(family_id, idempotency_key)
    where idempotency_key is not null;

create index if not exists idx_family_activities_family_date
    on public.family_activities(family_id, activity_date);

-- 2. Activity participants & RSVPs
create table if not exists public.family_activity_participants (
    id uuid primary key default gen_random_uuid(),
    activity_id uuid not null references public.family_activities(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    rsvp_status text not null default 'pending'
        check (rsvp_status in ('pending', 'accepted', 'declined')),
    responded_at timestamptz,
    created_at timestamptz not null default now(),
    unique (activity_id, user_id)
);

create index if not exists idx_activity_participants_activity
    on public.family_activity_participants(activity_id);

create index if not exists idx_activity_participants_user
    on public.family_activity_participants(user_id);

drop trigger if exists trg_family_activities_updated_at on public.family_activities;
create trigger trg_family_activities_updated_at
before update on public.family_activities
for each row execute function public.set_updated_at();

-- 3. Row Level Security
alter table public.family_activities enable row level security;
alter table public.family_activity_participants enable row level security;

drop policy if exists "Family members can view family activities" on public.family_activities;
create policy "Family members can view family activities"
on public.family_activities for select
using (public.is_family_member(family_id));

drop policy if exists "Family members can create family activities" on public.family_activities;
create policy "Family members can create family activities"
on public.family_activities for insert
with check (
    public.is_family_member(family_id)
    and auth.uid() = created_by
);

drop policy if exists "Creators or admins can update family activities" on public.family_activities;
create policy "Creators or admins can update family activities"
on public.family_activities for update
using (
    auth.uid() = created_by
    or public.is_family_admin(family_id)
)
with check (
    auth.uid() = created_by
    or public.is_family_admin(family_id)
);

drop policy if exists "Family members can view activity participants" on public.family_activity_participants;
create policy "Family members can view activity participants"
on public.family_activity_participants for select
using (
    exists (
        select 1 from public.family_activities a
        where a.id = activity_id
          and public.is_family_member(a.family_id)
    )
);

drop policy if exists "Creators or admins can invite eligible family members" on public.family_activity_participants;
create policy "Creators or admins can invite eligible family members"
on public.family_activity_participants for insert
with check (
    exists (
        select 1 from public.family_activities a
        join public.family_members fm
          on fm.family_id = a.family_id
         and fm.user_id = family_activity_participants.user_id
        where a.id = activity_id
          and (a.created_by = auth.uid() or public.is_family_admin(a.family_id))
    )
);

drop policy if exists "Participants can update their own RSVP" on public.family_activity_participants;
create policy "Participants can update their own RSVP"
on public.family_activity_participants for update
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

-- 4. Enable Supabase Realtime
do $$
begin
    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'family_activities'
    ) then
        alter publication supabase_realtime add table public.family_activities;
    end if;
    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'family_activity_participants'
    ) then
        alter publication supabase_realtime add table public.family_activity_participants;
    end if;
end $$;

notify pgrst, 'reload schema';
