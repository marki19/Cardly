-- =============================================
-- Fix open INSERT policies on audit/log tables.
--
-- The original WITH CHECK (true) allowed any authenticated user to insert
-- arbitrary rows, enabling fabrication of credit grants and usage stats.
-- service_role bypasses RLS entirely, so edge functions are unaffected.
-- =============================================

-- credit_transactions: deny direct inserts from authenticated/anon
DROP POLICY IF EXISTS "Service role inserts credit_transactions" ON public.credit_transactions;
CREATE POLICY "Service role inserts credit_transactions"
  ON public.credit_transactions FOR INSERT
  WITH CHECK (false);

-- ai_generations: deny direct inserts from authenticated/anon
DROP POLICY IF EXISTS "Service role inserts ai_generations" ON public.ai_generations;
CREATE POLICY "Service role inserts ai_generations"
  ON public.ai_generations FOR INSERT
  WITH CHECK (false);

-- guest_sessions: deny direct inserts from authenticated/anon
DROP POLICY IF EXISTS "Service role inserts guest_sessions" ON public.guest_sessions;
CREATE POLICY "Service role inserts guest_sessions"
  ON public.guest_sessions FOR INSERT
  WITH CHECK (false);
