-- Phase 2 & 3: Usernames on profiles + description/image_url on families

-- 1. Add unique username to profiles
alter table public.profiles
    add column if not exists username text;

create unique index if not exists idx_profiles_username_lower
    on public.profiles (lower(username))
    where username is not null;

-- 2. Add description and image_url to families
alter table public.families
    add column if not exists description text not null default '',
    add column if not exists image_url text;

-- 3. Update handle_new_user trigger to persist username from signup metadata
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    meta_username text;
begin
    meta_username := nullif(lower(trim(coalesce(new.raw_user_meta_data ->> 'username', ''))), '');

    insert into public.profiles (id, email, full_name, username)
    values (
        new.id,
        coalesce(new.email, ''),
        coalesce(new.raw_user_meta_data ->> 'full_name', ''),
        meta_username
    )
    on conflict (id) do update
        set email = excluded.email,
            full_name = case
                when excluded.full_name <> '' then excluded.full_name
                else public.profiles.full_name
            end,
            username = coalesce(public.profiles.username, excluded.username);
    return new;
end;
$$;
