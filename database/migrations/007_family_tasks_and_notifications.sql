-- Milestone 3 (Family AI Assistant): Family Tasks & In-App Notifications with RLS and Realtime

-- 1. Family tasks
create table if not exists public.family_tasks (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references public.families(id) on delete cascade,
    title text not null check (char_length(trim(title)) between 1 and 140),
    description text not null default '',
    created_by uuid not null references public.profiles(id) on delete cascade,
    assigned_to uuid references public.profiles(id) on delete set null,
    activity_id uuid references public.family_activities(id) on delete set null,
    due_date date,
    due_time time,
    priority text not null default 'medium'
        check (priority in ('low', 'medium', 'high', 'urgent')),
    status text not null default 'pending'
        check (status in ('pending', 'in_progress', 'completed', 'cancelled')),
    idempotency_key text,
    completed_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists idx_family_tasks_idempotency
    on public.family_tasks(family_id, idempotency_key)
    where idempotency_key is not null;

create index if not exists idx_family_tasks_family_status
    on public.family_tasks(family_id, status, due_date);

create index if not exists idx_family_tasks_assigned_to
    on public.family_tasks(assigned_to);

create index if not exists idx_family_tasks_activity_id
    on public.family_tasks(activity_id);

drop trigger if exists trg_family_tasks_updated_at on public.family_tasks;
create trigger trg_family_tasks_updated_at
before update on public.family_tasks
for each row execute function public.set_updated_at();

-- 2. Persistent in-app notifications for task updates
create table if not exists public.family_notifications (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references public.families(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    task_id uuid references public.family_tasks(id) on delete cascade,
    kind text not null check (
        kind in (
            'task_assigned',
            'task_reassigned',
            'task_deadline_changed',
            'task_cancelled',
            'task_completed'
        )
    ),
    message text not null,
    is_read boolean not null default false,
    created_at timestamptz not null default now()
);

create index if not exists idx_family_notifications_user_unread
    on public.family_notifications(user_id, is_read, created_at desc);

-- 3. Row Level Security
alter table public.family_tasks enable row level security;
alter table public.family_notifications enable row level security;

drop policy if exists "Family members can view family tasks" on public.family_tasks;
create policy "Family members can view family tasks"
on public.family_tasks for select
using (public.is_family_member(family_id));

drop policy if exists "Family members can create tasks for eligible members" on public.family_tasks;
create policy "Family members can create tasks for eligible members"
on public.family_tasks for insert
with check (
    public.is_family_member(family_id)
    and auth.uid() = created_by
    and (
        assigned_to is null
        or exists (
            select 1 from public.family_members fm
            where fm.family_id = family_tasks.family_id
              and fm.user_id = family_tasks.assigned_to
        )
    )
);

drop policy if exists "Authorized family members can update tasks" on public.family_tasks;
create policy "Authorized family members can update tasks"
on public.family_tasks for update
using (
    auth.uid() = created_by
    or auth.uid() = assigned_to
    or public.is_family_admin(family_id)
)
with check (
    public.is_family_member(family_id)
    and (
        assigned_to is null
        or exists (
            select 1 from public.family_members fm
            where fm.family_id = family_tasks.family_id
              and fm.user_id = family_tasks.assigned_to
        )
    )
);

drop policy if exists "Users can view their own notifications" on public.family_notifications;
create policy "Users can view their own notifications"
on public.family_notifications for select
using (auth.uid() = user_id);

drop policy if exists "Users can mark their own notifications read" on public.family_notifications;
create policy "Users can mark their own notifications read"
on public.family_notifications for update
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

-- 4. Enable Supabase Realtime
do $$
begin
    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'family_tasks'
    ) then
        alter publication supabase_realtime add table public.family_tasks;
    end if;
    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'family_notifications'
    ) then
        alter publication supabase_realtime add table public.family_notifications;
    end if;
end $$;

notify pgrst, 'reload schema';
