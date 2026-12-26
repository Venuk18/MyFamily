-- Phase 3 Voice & Translation: Add preferred_language to public.profiles

alter table public.profiles
    add column if not exists preferred_language text not null default 'en-IN';

notify pgrst, 'reload schema';
