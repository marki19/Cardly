-- =============================================
-- 1. refund_credit — reverses a reserved credit when generation fails.
-- 2. generation_queue INSERT policy — the queue gate was a silent no-op.
--
-- generate-flashcards used to check credits, run the AI call, then deduct.
-- Any number of parallel requests could pass the check on a single credit and
-- only the first deduction succeeded, so N-1 generations were free. The edge
-- function now reserves the credit first (deduct_credits, which locks the row
-- with SELECT ... FOR UPDATE) and refunds on failure. This migration supplies
-- the refund side.
--
-- The queue gate counted `status = 'processing'` rows, but the table had no
-- INSERT policy, so every insert was rejected by RLS and the error discarded.
-- The count was always 0 and the "2 concurrent" limit never applied. Adding
-- the policy makes the gate real; it stays advisory, since the credit
-- reservation is what bounds spend.
-- =============================================

-- ── 1. refund_credit ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.refund_credit(p_user_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- service_role only: callers must not be able to mint credits.
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    RAISE EXCEPTION 'refund_credit: permission denied.';
  END IF;

  UPDATE public.profiles
  SET credits = credits + 1,
      total_credits_spent = GREATEST(COALESCE(total_credits_spent, 0) - 1, 0)
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'refund_credit: user not found.';
  END IF;

  INSERT INTO public.credit_transactions (user_id, amount, type, description)
  VALUES (p_user_id, 1, 'refund', 'Flashcard generation failed');

  UPDATE public.daily_credit_usage
  SET credits_used = GREATEST(credits_used - 1, 0)
  WHERE user_id = p_user_id AND date = CURRENT_DATE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.refund_credit(UUID) FROM public;
REVOKE EXECUTE ON FUNCTION public.refund_credit(UUID) FROM anon;
REVOKE EXECUTE ON FUNCTION public.refund_credit(UUID) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.refund_credit(UUID) TO service_role;

-- ── 2. generation_queue INSERT policy ───────────────────────────────────────
DROP POLICY IF EXISTS "Users insert own queue" ON public.generation_queue;
CREATE POLICY "Users insert own queue"
  ON public.generation_queue FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);
