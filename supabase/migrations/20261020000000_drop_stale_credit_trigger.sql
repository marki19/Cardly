-- =============================================
-- Remove the stale auth.users trigger left behind when admin_credits was dropped.
--
-- 20260927120900_give_default_credits.sql created public.handle_new_user_credits()
-- and the on_auth_user_created_credits trigger. 20261004120000_credit_system_overhaul.sql
-- dropped public.admin_credits (profiles.credits is the single source of truth now),
-- but it never dropped the trigger or function. Postgres does not track plpgsql body
-- dependencies, so the trigger survived the DROP TABLE.
--
-- Result: every new signup — anonymous or Google — fails inside the trigger with
-- "relation public.admin_credits does not exist". GoTrue surfaces this to clients as
-- "Database error creating anonymous user" / "Database error saving new user".
-- =============================================

DROP TRIGGER IF EXISTS on_auth_user_created_credits ON auth.users;
DROP FUNCTION IF EXISTS public.handle_new_user_credits();
