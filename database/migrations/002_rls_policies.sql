-- Milestone 2: Row Level Security (RLS) Policies

alter table public.profiles enable row level security;
alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.family_invitations enable row level security;

-- Helper functions (SECURITY DEFINER avoids recursive RLS evaluation on family_members)
create or replace function public.is_family_member(target_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.family_members
        where family_id = target_family_id
          and user_id = auth.uid()
    );
$$;

create or replace function public.is_family_admin(target_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.family_members
        where family_id = target_family_id
          and user_id = auth.uid()
          and role in ('owner', 'admin')
    );
$$;

-- Profiles policies
drop policy if exists "Users can view own and co-member profiles" on public.profiles;
create policy "Users can view own and co-member profiles"
on public.profiles for select
using (
    auth.uid() = id
    or exists (
        select 1
        from public.family_members fm_self
        join public.family_members fm_other
          on fm_self.family_id = fm_other.family_id
        where fm_self.user_id = auth.uid()
          and fm_other.user_id = profiles.id
    )
);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
on public.profiles for insert
with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
on public.profiles for update
using (auth.uid() = id)
with check (auth.uid() = id);

-- Families policies
drop policy if exists "Members can view their families" on public.families;
create policy "Members can view their families"
on public.families for select
using (public.is_family_member(id));

drop policy if exists "Authenticated users can create families" on public.families;
create policy "Authenticated users can create families"
on public.families for insert
with check (auth.uid() = created_by);

drop policy if exists "Admins and owners can update their families" on public.families;
create policy "Admins and owners can update their families"
on public.families for update
using (public.is_family_admin(id))
with check (public.is_family_admin(id));

drop policy if exists "Owners can delete their families" on public.families;
create policy "Owners can delete their families"
on public.families for delete
using (
    exists (
        select 1
        from public.family_members
        where family_id = id
          and user_id = auth.uid()
          and role = 'owner'
    )
);

-- Family members policies
drop policy if exists "Members can view co-members" on public.family_members;
create policy "Members can view co-members"
on public.family_members for select
using (public.is_family_member(family_id));

drop policy if exists "Admins can add family members" on public.family_members;
create policy "Admins can add family members"
on public.family_members for insert
with check (
    public.is_family_admin(family_id)
    or (
        auth.uid() = user_id
        and role = 'owner'
        and exists (
            select 1 from public.families f
            where f.id = family_id and f.created_by = auth.uid()
        )
    )
);

drop policy if exists "Admins can update member roles" on public.family_members;
create policy "Admins can update member roles"
on public.family_members for update
using (public.is_family_admin(family_id))
with check (public.is_family_admin(family_id));

drop policy if exists "Admins can remove members or users can leave" on public.family_members;
create policy "Admins can remove members or users can leave"
on public.family_members for delete
using (
    public.is_family_admin(family_id)
    or auth.uid() = user_id
);

-- Family invitations policies
drop policy if exists "Admins can view family invitations" on public.family_invitations;
create policy "Admins can view family invitations"
on public.family_invitations for select
using (public.is_family_admin(family_id));

drop policy if exists "Admins can create family invitations" on public.family_invitations;
create policy "Admins can create family invitations"
on public.family_invitations for insert
with check (
    public.is_family_admin(family_id)
    and auth.uid() = invited_by
);

drop policy if exists "Admins can update family invitations" on public.family_invitations;
create policy "Admins can update family invitations"
on public.family_invitations for update
using (public.is_family_admin(family_id))
with check (public.is_family_admin(family_id));

drop policy if exists "Admins can delete family invitations" on public.family_invitations;
create policy "Admins can delete family invitations"
on public.family_invitations for delete
using (public.is_family_admin(family_id));
