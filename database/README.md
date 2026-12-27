# Database migrations

Run these SQL migrations in order in your Supabase project's **SQL Editor**
(or via the Supabase CLI):

1. `migrations/001_profiles_and_families.sql` — creates `profiles`, `families`,
   `family_members`, and `family_invitations`, plus indexes and the
   `auth.users` profile trigger.
2. `migrations/002_rls_policies.sql` — enables Row Level Security (RLS) on all
   tables and creates helper functions and access policies.
3. `migrations/003_usernames_and_family_settings.sql` — adds unique `username`
   to `profiles` and `description` / `image_url` to `families`.
4. `migrations/004_groups_and_messaging.sql` — adds `kind` (`family`/`friends`)
   to `families`, creates `conversations`, `conversation_participants`, and
   `messages` with RLS and Supabase Realtime.
5. `migrations/005_profile_preferred_language.sql` — adds `preferred_language`
   (default `'en-IN'`) to `public.profiles`.
6. `migrations/006_family_activities.sql` — creates `family_activities` and
   `family_activity_participants` with RLS policies and Supabase Realtime.
7. `migrations/007_family_tasks_and_notifications.sql` — creates `family_tasks`
   and `family_notifications` with RLS policies and Supabase Realtime.
8. `migrations/008_activity_participation_policy.sql` — adds `participation_policy`
   (`'open'` / `'invite_only'`) to `family_activities` and open-join RLS policy.
9. `migrations/009_multiplayer_games.sql` — creates `game_sessions`,
   `game_session_players`, `game_questions`, `game_answers`, and `game_scores`
   with RLS policies and Supabase Realtime.
10. `migrations/010_collaborative_stories.sql` — creates `family_stories` and
    `family_story_chapters` with RLS policies and Supabase Realtime.
11. `migrations/011_preferences_and_proactive_intelligence.sql` — creates
    `member_experience_preferences` and `proactive_suggestion_events` with RLS.
12. `migrations/012_interactive_experiences_v2.sql` — adds persistent
    `assistant_proposals`, multi-mechanic `game_sessions`/`game_questions`/`game_answers`
    extensions, and `activity_contributions` with RLS and Realtime.
13. `migrations/013_proactive_companion_messaging.sql` — adds `assistant_conversations`,
    `assistant_messages`, `proactive_scheduler_runs`, and extends preferences/events
    for autonomous direct messaging, delivery/read tracking, and distributed locking.
14. `migrations/014_demo_access_control.sql` — adds `is_demo_account` (default `false`)
    to `public.profiles` so demo access is restricted to designated accounts.
