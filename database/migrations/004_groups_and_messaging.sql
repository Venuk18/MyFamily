-- Phase 4: Family & Friends Groups, Real-Time Conversations, Messages, Read Receipts & RLS

-- 1. Support both 'family' and 'friends' spaces in public.families
alter table public.families
    add column if not exists kind text not null default 'family'
    check (kind in ('family', 'friends'));

-- 2. Conversations (group chats and direct messages)
create table if not exists public.conversations (
    id uuid primary key default gen_random_uuid(),
    family_id uuid references public.families(id) on delete cascade,
    kind text not null check (kind in ('group', 'direct')),
    title text not null default '',
    created_by uuid not null references public.profiles(id) on delete cascade,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- 3. Conversation participants & per-user read state
create table if not exists public.conversation_participants (
    conversation_id uuid not null references public.conversations(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    last_read_at timestamptz not null default '1970-01-01T00:00:00Z',
    last_read_message_id uuid,
    joined_at timestamptz not null default now(),
    primary key (conversation_id, user_id)
);

-- 4. Persistent messages
create table if not exists public.messages (
    id uuid primary key default gen_random_uuid(),
    conversation_id uuid not null references public.conversations(id) on delete cascade,
    sender_id uuid not null references public.profiles(id) on delete cascade,
    content text not null default '',
    attachment_url text,
    attachment_type text check (attachment_type in ('image', 'file', 'voice')),
    attachment_name text,
    created_at timestamptz not null default now()
);

create index if not exists idx_conversations_family_id on public.conversations(family_id);
create index if not exists idx_conv_participants_user_id on public.conversation_participants(user_id);
create index if not exists idx_messages_conversation_created on public.messages(conversation_id, created_at desc);

drop trigger if exists trg_conversations_updated_at on public.conversations;
create trigger trg_conversations_updated_at
before update on public.conversations
for each row execute function public.set_updated_at();

-- 5. Row Level Security
alter table public.conversations enable row level security;
alter table public.conversation_participants enable row level security;
alter table public.messages enable row level security;

create or replace function public.is_conversation_participant(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.conversation_participants
        where conversation_id = target_conversation_id
          and user_id = auth.uid()
    );
$$;

drop policy if exists "Participants can view conversations" on public.conversations;
create policy "Participants can view conversations"
on public.conversations for select
using (public.is_conversation_participant(id));

drop policy if exists "Authenticated users can create conversations" on public.conversations;
create policy "Authenticated users can create conversations"
on public.conversations for insert
with check (auth.uid() = created_by);

drop policy if exists "Participants can update conversations" on public.conversations;
create policy "Participants can update conversations"
on public.conversations for update
using (public.is_conversation_participant(id));

drop policy if exists "Participants can view conversation participants" on public.conversation_participants;
create policy "Participants can view conversation participants"
on public.conversation_participants for select
using (public.is_conversation_participant(conversation_id));

drop policy if exists "Creators or participants can add participants" on public.conversation_participants;
create policy "Creators or participants can add participants"
on public.conversation_participants for insert
with check (
    auth.uid() = user_id
    or exists (
        select 1 from public.conversations c
        where c.id = conversation_id and c.created_by = auth.uid()
    )
);

drop policy if exists "Users can update their own read receipt" on public.conversation_participants;
create policy "Users can update their own read receipt"
on public.conversation_participants for update
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "Participants can read messages" on public.messages;
create policy "Participants can read messages"
on public.messages for select
using (public.is_conversation_participant(conversation_id));

drop policy if exists "Participants can send messages as themselves" on public.messages;
create policy "Participants can send messages as themselves"
on public.messages for insert
with check (
    auth.uid() = sender_id
    and public.is_conversation_participant(conversation_id)
);

-- Enable Supabase Realtime for live messages and read receipts
do $$
begin
    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
    ) then
        alter publication supabase_realtime add table public.messages;
    end if;
    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_participants'
    ) then
        alter publication supabase_realtime add table public.conversation_participants;
    end if;
end $$;

-- Refresh PostgREST schema cache immediately
notify pgrst, 'reload schema';
