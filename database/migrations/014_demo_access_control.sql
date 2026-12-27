-- V1 Production Cleanup: Designated Demo Account Access Control

alter table public.profiles
    add column if not exists is_demo_account boolean not null default false;

create index if not exists idx_profiles_is_demo_account
    on public.profiles(id)
    where is_demo_account = true;
