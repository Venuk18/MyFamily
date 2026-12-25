-- Milestone 2: Profiles, Families, Family Members, and Invitations

create extension if not exists "pgcrypto";

-- 1. User profiles linked 1:1 with auth.users
create table if not exists public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    email text not null,
    full_name text not null default '',
    avatar_url text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- 2. Families
create table if not exists public.families (
    id uuid primary key default gen_random_uuid(),
    name text not null check (char_length(trim(name)) between 1 and 80),
    created_by uuid not null references public.profiles(id) on delete cascade,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- 3. Family memberships and roles
create table if not exists public.family_members (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references public.families(id) on delete cascade,
    user_id uuid not null references public.profiles(id) on delete cascade,
    role text not null check (role in ('owner', 'admin', 'member')),
    joined_at timestamptz not null default now(),
    unique (family_id, user_id)
);

-- 4. Secure family invitations (stores SHA-256 hash of raw token)
create table if not exists public.family_invitations (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references public.families(id) on delete cascade,
    invited_by uuid not null references public.profiles(id) on delete cascade,
    email text,
    role text not null default 'member' check (role in ('admin', 'member')),
    token_hash text not null unique,
    status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
    expires_at timestamptz not null default (now() + interval '7 days'),
    accepted_by uuid references public.profiles(id) on delete set null,
    accepted_at timestamptz,
    created_at timestamptz not null default now()
);

-- Indexes for common lookups
create index if not exists idx_family_members_user_id on public.family_members(user_id);
create index if not exists idx_family_members_family_id on public.family_members(family_id);
create index if not exists idx_family_invitations_family_id on public.family_invitations(family_id);
create index if not exists idx_family_invitations_token_hash on public.family_invitations(token_hash);

-- Trigger to keep updated_at current
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists trg_families_updated_at on public.families;
create trigger trg_families_updated_at
before update on public.families
for each row execute function public.set_updated_at();

-- Automatically create a profile row when a Supabase Auth user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    insert into public.profiles (id, email, full_name)
    values (
        new.id,
        coalesce(new.email, ''),
        coalesce(new.raw_user_meta_data ->> 'full_name', '')
    )
    on conflict (id) do update
        set email = excluded.email,
            full_name = case
                when excluded.full_name <> '' then excluded.full_name
                else public.profiles.full_name
            end;
    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();
