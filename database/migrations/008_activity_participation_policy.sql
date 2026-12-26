-- Stage 2 correction: Explicit activity participation policy (open vs invite_only)

alter table public.family_activities
    add column if not exists participation_policy text not null default 'open'
    check (participation_policy in ('open', 'invite_only'));

-- Allow family members to voluntarily join open (non-cancelled) activities via RLS as well
drop policy if exists "Family members can join open activities" on public.family_activity_participants;
create policy "Family members can join open activities"
on public.family_activity_participants for insert
with check (
    auth.uid() = user_id
    and exists (
        select 1 from public.family_activities a
        where a.id = activity_id
          and a.participation_policy = 'open'
          and a.status <> 'cancelled'
          and public.is_family_member(a.family_id)
    )
);

notify pgrst, 'reload schema';
