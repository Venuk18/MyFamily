-- Phase 4D: Personalization Preferences & Proactive Intelligence

-- 1. Member experience preferences (scoped per user and family/group)
create table if not exists public.member_experience_preferences (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    family_id uuid not null references public.families(id) on delete cascade,
    interests text[] not null default '{}',
    favorite_games text[] not null default '{}',
    favorite_activities text[] not null default '{}',
    preferred_categories text[] not null default '{}',
    communication_style text not null default 'warm'
        check (communication_style in ('warm', 'playful', 'concise')),
    storytelling_preferences text[] not null default '{}',
    preferred_duration_minutes int not null default 20
        check (preferred_duration_minutes between 5 and 240),
    participation_mode text not null default 'hybrid'
        check (participation_mode in ('in_person', 'remote', 'hybrid')),
    proactive_enabled boolean not null default false,
    suggestion_frequency text not null default 'balanced'
        check (suggestion_frequency in ('low', 'balanced', 'frequent')),
    quiet_hours_start text,
    quiet_hours_end text,
    notification_opt_in boolean not null default true,
    cooldown_hours int not null default 24
        check (cooldown_hours between 1 and 168),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id, family_id)
);

create index if not exists idx_member_exp_prefs_user_family
    on public.member_experience_preferences(user_id, family_id);

-- 2. Proactive suggestion events (cooldown, snooze, dismissal & explainability)
create table if not exists public.proactive_suggestion_events (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    family_id uuid not null references public.families(id) on delete cascade,
    suggestion_key text not null,
    experience_type text not null,
    title text not null,
    rationale text not null,
    status text not null default 'shown'
        check (status in ('shown', 'accepted', 'dismissed', 'snoozed')),
    snoozed_until timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id, family_id, suggestion_key)
);

create index if not exists idx_proactive_events_user_family_created
    on public.proactive_suggestion_events(user_id, family_id, created_at desc);

drop trigger if exists trg_member_exp_prefs_updated_at on public.member_experience_preferences;
create trigger trg_member_exp_prefs_updated_at
before update on public.member_experience_preferences
for each row execute function public.set_updated_at();

drop trigger if exists trg_proactive_events_updated_at on public.proactive_suggestion_events;
create trigger trg_proactive_events_updated_at
before update on public.proactive_suggestion_events
for each row execute function public.set_updated_at();

-- Row Level Security
alter table public.member_experience_preferences enable row level security;
alter table public.proactive_suggestion_events enable row level security;

drop policy if exists "Users can view own family preferences" on public.member_experience_preferences;
create policy "Users can view own family preferences"
on public.member_experience_preferences for select
using (auth.uid() = user_id and public.is_family_member(family_id));

drop policy if exists "Users can insert own family preferences" on public.member_experience_preferences;
create policy "Users can insert own family preferences"
on public.member_experience_preferences for insert
with check (auth.uid() = user_id and public.is_family_member(family_id));

drop policy if exists "Users can update own family preferences" on public.member_experience_preferences;
create policy "Users can update own family preferences"
on public.member_experience_preferences for update
using (auth.uid() = user_id and public.is_family_member(family_id))
with check (auth.uid() = user_id and public.is_family_member(family_id));

drop policy if exists "Users can view own proactive events" on public.proactive_suggestion_events;
create policy "Users can view own proactive events"
on public.proactive_suggestion_events for select
using (auth.uid() = user_id and public.is_family_member(family_id));

drop policy if exists "Users can insert own proactive events" on public.proactive_suggestion_events;
create policy "Users can insert own proactive events"
on public.proactive_suggestion_events for insert
with check (auth.uid() = user_id and public.is_family_member(family_id));

drop policy if exists "Users can update own proactive events" on public.proactive_suggestion_events;
create policy "Users can update own proactive events"
on public.proactive_suggestion_events for update
using (auth.uid() = user_id and public.is_family_member(family_id))
with check (auth.uid() = user_id and public.is_family_member(family_id));

notify pgrst, 'reload schema';
