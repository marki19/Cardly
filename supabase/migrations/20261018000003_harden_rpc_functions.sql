-- =============================================
-- Additional hardening beyond the original audit plan.
--
-- Found while implementing Task 5: the same "caller supplies the user id"
-- pattern exists on other SECURITY DEFINER functions that are granted to
-- `authenticated`.
--
--   1. deduct_credits(user_id, amount) — any signed-in user could drain
--      another user's credits by passing their user id. It is called by the
--      generate-flashcards edge function with the caller's own JWT, so the
--      fix is to require auth.uid() = user_id for non-service callers.
--
--   2. claim_next_queue_job / complete_queue_job / fail_queue_job /
--      get_queue_position — worker helpers that no client calls. Any
--      authenticated user could complete/fail other users' queue jobs.
--      They are now service_role only.
-- =============================================

-- ── 1. deduct_credits: self-service only for non-service callers ───────────
CREATE OR REPLACE FUNCTION public.deduct_credits(user_id UUID, amount INT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_credits INTEGER;
  caller UUID;
BEGIN
  -- The edge function runs this with the caller's JWT (role `authenticated`),
  -- so a signed-in user may only ever deduct their own credits.
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    caller := auth.uid();
    IF caller IS NULL OR caller <> $1 THEN
      RAISE EXCEPTION 'deduct_credits: permission denied.';
    END IF;
  END IF;

  -- Check and deduct from profiles.credits
  SELECT credits INTO current_credits FROM public.profiles WHERE id = $1 FOR UPDATE;

  IF current_credits IS NULL THEN
    RAISE EXCEPTION 'User not found.';
  END IF;

  IF current_credits < amount THEN
    RAISE EXCEPTION 'Insufficient credits.';
  END IF;

  -- Deduct from profiles.credits
  UPDATE public.profiles
  SET credits = credits - amount,
      total_credits_spent = total_credits_spent + amount
  WHERE id = $1;

  -- Log the usage
  INSERT INTO public.credit_transactions (user_id, amount, type, description)
  VALUES ($1, -amount, 'usage', 'Flashcard generation');

  -- Log daily usage
  INSERT INTO public.daily_credit_usage (user_id, date, credits_used)
  VALUES ($1, CURRENT_DATE, amount)
  ON CONFLICT (user_id, date)
  DO UPDATE SET credits_used = daily_credit_usage.credits_used + amount;
END;
$$;

-- Still executable by `authenticated` (the app's edge function calls it with the
-- user's JWT), but the body now enforces auth.uid() = user_id.
REVOKE EXECUTE ON FUNCTION public.deduct_credits(UUID, INT) FROM public;
REVOKE EXECUTE ON FUNCTION public.deduct_credits(UUID, INT) FROM anon;
GRANT EXECUTE ON FUNCTION public.deduct_credits(UUID, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.deduct_credits(UUID, INT) TO service_role;

-- ── 2. Queue worker helpers: service_role only ────────────────────────────
REVOKE EXECUTE ON FUNCTION public.claim_next_queue_job() FROM public;
REVOKE EXECUTE ON FUNCTION public.claim_next_queue_job() FROM anon;
REVOKE EXECUTE ON FUNCTION public.claim_next_queue_job() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_queue_job() TO service_role;

REVOKE EXECUTE ON FUNCTION public.get_queue_position(UUID) FROM public;
REVOKE EXECUTE ON FUNCTION public.get_queue_position(UUID) FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_queue_position(UUID) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.get_queue_position(UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.complete_queue_job(UUID, JSONB) FROM public;
REVOKE EXECUTE ON FUNCTION public.complete_queue_job(UUID, JSONB) FROM anon;
REVOKE EXECUTE ON FUNCTION public.complete_queue_job(UUID, JSONB) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.complete_queue_job(UUID, JSONB) TO service_role;

REVOKE EXECUTE ON FUNCTION public.fail_queue_job(UUID, TEXT) FROM public;
REVOKE EXECUTE ON FUNCTION public.fail_queue_job(UUID, TEXT) FROM anon;
REVOKE EXECUTE ON FUNCTION public.fail_queue_job(UUID, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.fail_queue_job(UUID, TEXT) TO service_role;
