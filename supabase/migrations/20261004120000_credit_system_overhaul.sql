-- =============================================
-- CREDIT SYSTEM OVERHAUL
-- Single source of truth: profiles.credits
-- Add credit_transactions for audit trail
-- Add grant_credits function for admin operations
-- =============================================

-- 1. Add columns to profiles for tracking
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS total_credits_spent INTEGER DEFAULT 0;

-- 2. Create credit_transactions table for full audit trail
CREATE TABLE IF NOT EXISTS public.credit_transactions (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type = ANY (ARRAY['grant'::text, 'usage'::text, 'refund'::text, 'admin_adjustment'::text])),
  description TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT credit_transactions_pkey PRIMARY KEY (id)
);

-- Index for common queries
CREATE INDEX IF NOT EXISTS idx_credit_transactions_user_id ON public.credit_transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_credit_transactions_created_at ON public.credit_transactions(created_at DESC);

-- 3. Enable RLS on credit_transactions
ALTER TABLE public.credit_transactions ENABLE ROW LEVEL SECURITY;

-- Users can view their own transactions
DROP POLICY IF EXISTS "Users view own credit_transactions" ON public.credit_transactions;
CREATE POLICY "Users view own credit_transactions"
  ON public.credit_transactions FOR SELECT
  USING (auth.uid() = user_id);

-- Service role (edge functions) can insert
DROP POLICY IF EXISTS "Service role inserts credit_transactions" ON public.credit_transactions;
CREATE POLICY "Service role inserts credit_transactions"
  ON public.credit_transactions FOR INSERT
  WITH CHECK (true);

-- 4. Create grant_credits function (additive, never resets)
CREATE OR REPLACE FUNCTION public.grant_credits(
  target_user_id UUID,
  amount INTEGER,
  description TEXT,
  admin_user_id UUID DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_admin BOOLEAN := FALSE;
BEGIN
  -- Verify admin privileges (unless called by service_role)
  IF current_user <> 'postgres' AND current_user <> 'service_role' THEN
    SELECT is_admin INTO is_admin FROM public.profiles WHERE id = admin_user_id;
    IF NOT is_admin THEN
      RAISE EXCEPTION 'Only admins can grant credits.';
    END IF;
  END IF;

  -- Add credits (additive)
  UPDATE public.profiles
  SET credits = credits + amount
  WHERE id = target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user not found.';
  END IF;

  -- Log the transaction
  INSERT INTO public.credit_transactions (user_id, amount, type, description, created_by)
  VALUES (target_user_id, amount, 'grant', description, admin_user_id);
END;
$$;

-- 5. Create adjust_credits function (for manual admin adjustments, can be negative)
CREATE OR REPLACE FUNCTION public.adjust_credits(
  target_user_id UUID,
  new_total INTEGER,
  description TEXT,
  admin_user_id UUID DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_admin BOOLEAN := FALSE;
  old_credits INTEGER;
BEGIN
  -- Verify admin privileges
  IF current_user <> 'postgres' AND current_user <> 'service_role' THEN
    SELECT is_admin INTO is_admin FROM public.profiles WHERE id = admin_user_id;
    IF NOT is_admin THEN
      RAISE EXCEPTION 'Only admins can adjust credits.';
    END IF;
  END IF;

  -- Get current credits
  SELECT credits INTO old_credits FROM public.profiles WHERE id = target_user_id;
  IF old_credits IS NULL THEN
    RAISE EXCEPTION 'Target user not found.';
  END IF;

  -- Set new total
  UPDATE public.profiles
  SET credits = new_total
  WHERE id = target_user_id;

  -- Log the adjustment (amount = delta)
  INSERT INTO public.credit_transactions (user_id, amount, type, description, created_by)
  VALUES (target_user_id, new_total - old_credits, 'admin_adjustment', description, admin_user_id);
END;
$$;

-- 6. Update deduct_credits to use profiles.credits (single source of truth)
CREATE OR REPLACE FUNCTION public.deduct_credits(user_id UUID, amount INT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_credits INTEGER;
BEGIN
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

-- 7. Migrate existing admin_credits data to profiles.credits
-- (Safe to run multiple times - adds to existing credits)
DO $$
DECLARE
  rec RECORD;
BEGIN
  IF EXISTS (SELECT FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'admin_credits') THEN
    FOR rec IN EXECUTE 'SELECT user_id, credits FROM public.admin_credits' LOOP
      UPDATE public.profiles
      SET credits = credits + rec.credits
      WHERE id = rec.user_id;

      -- Log the migration
      INSERT INTO public.credit_transactions (user_id, amount, type, description)
      VALUES (rec.user_id, rec.credits, 'grant', 'Migration from admin_credits table')
      ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;
END $$;

-- 8. Drop admin_credits table (after migration)
DROP TABLE IF EXISTS public.admin_credits CASCADE;

-- 9. Grant execute permissions
REVOKE EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) FROM public;
REVOKE EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) FROM public;
REVOKE EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) TO service_role;

-- deduct_credits already granted in 20240927190000_harden_security.sql