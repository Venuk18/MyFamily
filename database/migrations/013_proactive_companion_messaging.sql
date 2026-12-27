-- Proactive AI Family Companion: Assistant Direct Messaging, Delivery Tracking & Scheduler Locking

-- 1. Extend member_experience_preferences with timezone, pause, and daily/weekly caps
alter table public.member_experience_preferences
    add column if not exists timezone text not null default 'UTC',
    add column if not exists proactive_paused_until timestamptz,
    add column if not exists max_daily_proactive int not null default 1 check (max_daily_proactive between 1 and 10),
    add column if not exists max_weekly_proactive int not null default 4 check (max_weekly_proactive between 1 and 30);

-- 2. Extend proactive_suggestion_events for delivery & usefulness learning
alter table public.proactive_suggestion_events
    add column if not exists trigger_type text,
    add column if not exists feedback_rating text check (feedback_rating in ('useful', 'not_useful')),
    add column if not exists delivered_at timestamptz;

alter table public.proactive_suggestion_events
    drop constraint if exists proactive_suggestion_events_status_check;

alter table public.proactive_suggestion_events
    add constraint proactive_suggestion_events_status_check
    check (status in ('shown', 'delivered', 'accepted', 'dismissed', 'snoozed'));

-- 3. Dedicated Assistant Conversations (distinct from human-to-human conversations)
create table if not exists public.assistant_conversations (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    family_id uuid not null references public.families(id) on delete cascade,
    status text not null default 'active' check (status in ('active', 'paused', 'archived')),
    unread_count int not null default 0 check (unread_count >= 0),
    active_proposal_id uuid,
    active_trigger_type text,
    last_message_at timestamptz,
    last_read_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id, family_id)
);

create index if not exists idx_assistant_conversations_user
    on public.assistant_conversations(user_id, last_message_at desc);

-- 4. Assistant Messages (assistant-initiated DMs & user replies)
create table if not exists public.assistant_messages (
    id uuid primary key default gen_random_uuid(),
    conversation_id uuid not null references public.assistant_conversations(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    family_id uuid not null references public.families(id) on delete cascade,
    sender_type text not null check (sender_type in ('assistant', 'user')),
    content text not null,
    trigger_type text,
    suggestion_key text,
    experience_type text,
    proposal_id uuid,
    action_target text,
    metadata_json jsonb not null default '{}'::jsonb,
    delivery_status text not null default 'delivered'
        check (delivery_status in ('scheduled', 'delivered', 'read', 'dismissed', 'replied')),
    read_at timestamptz,
    created_at timestamptz not null default now()
);

create index if not exists idx_assistant_messages_conv_created
    on public.assistant_messages(conversation_id, created_at asc);

create unique index if not exists idx_assistant_messages_dedup_suggestion
    on public.assistant_messages(user_id, family_id, suggestion_key)
    where suggestion_key is not null and sender_type = 'assistant';

-- 5. Distributed Scheduler Runs & Locking Table
create table if not exists public.proactive_scheduler_runs (
    id uuid primary key default gen_random_uuid(),
    job_key text not null unique,
    worker_id text not null,
    status text not null default 'running' check (status in ('running', 'completed', 'failed')),
    evaluated_count int not null default 0,
    delivered_count int not null default 0,
    skipped_count int not null default 0,
    error_message text,
    started_at timestamptz not null default now(),
    completed_at timestamptz
);

drop trigger if exists trg_assistant_conversations_updated_at on public.assistant_conversations;
create trigger trg_assistant_conversations_updated_at
before update on public.assistant_conversations
for each row execute function public.set_updated_at();

-- Row Level Security
alter table public.assistant_conversations enable row level security;
alter table public.assistant_messages enable row level security;
alter table public.proactive_scheduler_runs enable row level security;

drop policy if exists "Users can view own assistant conversations" on public.assistant_conversations;
create policy "Users can view own assistant conversations"
on public.assistant_conversations for select
using (auth.uid() = user_id and public.is_family_member(family_id));

drop policy if exists "Users can update own assistant conversations" on public.assistant_conversations;
create policy "Users can update own assistant conversations"
on public.assistant_conversations for update
using (auth.uid() = user_id and public.is_family_member(family_id))
with check (auth.uid() = user_id and public.is_family_member(family_id));

drop policy if exists "Users can view own assistant messages" on public.assistant_messages;
create policy "Users can view own assistant messages"
on public.assistant_messages for select
using (auth.uid() = user_id and public.is_family_member(family_id));

drop policy if exists "Users can insert own assistant replies" on public.assistant_messages;
create policy "Users can insert own assistant replies"
on public.assistant_messages for insert
with check (auth.uid() = user_id and sender_type = 'user' and public.is_family_member(family_id));

-- Realtime publication
do $$
begin
    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and tablename = 'assistant_conversations'
    ) then
        alter publication supabase_realtime add table public.assistant_conversations;
    end if;
    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and tablename = 'assistant_messages'
    ) then
        alter publication supabase_realtime add table public.assistant_messages;
    end if;
end $$;
