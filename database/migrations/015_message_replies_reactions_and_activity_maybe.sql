-- Migration 015: Message replies, emoji reactions, and Activity "maybe" RSVP status
-- Safe and additive: preserves all existing rows and policies.

-- 1. Message replies and reactions on public.messages
alter table public.messages
    add column if not exists reply_to_message_id uuid references public.messages(id) on delete set null;

alter table public.messages
    add column if not exists reactions jsonb not null default '{}'::jsonb;

create index if not exists idx_messages_reply_to
    on public.messages(reply_to_message_id)
    where reply_to_message_id is not null;

-- 2. Allow participants to toggle emoji reactions via update policy (backend enforces participant check)
drop policy if exists "Participants can react to messages" on public.messages;
create policy "Participants can react to messages"
on public.messages for update
using (public.is_conversation_participant(conversation_id))
with check (public.is_conversation_participant(conversation_id));

-- 3. Allow 'maybe' RSVP status on public.family_activity_participants
do $$
declare
    cname text;
begin
    for cname in
        select con.conname
        from pg_constraint con
        join pg_class rel on rel.oid = con.conrelid
        join pg_namespace nsp on nsp.oid = rel.relnamespace
        where nsp.nspname = 'public'
          and rel.relname = 'family_activity_participants'
          and con.contype = 'c'
          and pg_get_constraintdef(con.oid) like '%rsvp_status%'
    loop
        execute format('alter table public.family_activity_participants drop constraint %I', cname);
    end loop;
end $$;

alter table public.family_activity_participants
    add constraint family_activity_participants_rsvp_status_check
    check (rsvp_status in ('pending', 'accepted', 'maybe', 'declined'));
