-- Database-driven daily allowance ($50.00/day = 5000 cents)
CREATE TABLE IF NOT EXISTS public.app_config (
  key TEXT PRIMARY KEY,
  value_int INTEGER,
  value_text TEXT,
  description TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.app_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users read app_config" ON public.app_config;
CREATE POLICY "Authenticated users read app_config"
  ON public.app_config FOR SELECT
  TO authenticated
  USING (true);

INSERT INTO public.app_config (key, value_int, description)
VALUES ('daily_allowance_cents', 5000, 'Daily free AI balance per user in cents ($50.00)')
ON CONFLICT (key) DO UPDATE
SET value_int = EXCLUDED.value_int,
    description = EXCLUDED.description,
    updated_at = NOW();

ALTER TABLE public.profiles
  ALTER COLUMN credits SET DEFAULT 5000;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS last_daily_reset DATE DEFAULT CURRENT_DATE;

UPDATE public.profiles
SET credits = LEAST(COALESCE(credits, 5000), 5000),
    last_daily_reset = CURRENT_DATE
WHERE credits > 5000 OR credits IS NULL;

CREATE OR REPLACE FUNCTION public.deduct_credits(user_id UUID, amount INT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_credits INTEGER;
  last_reset DATE;
  daily_cap INTEGER;
  caller UUID;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    caller := auth.uid();
    IF caller IS NULL OR caller <> $1 THEN
      RAISE EXCEPTION 'deduct_credits: permission denied.';
    END IF;
  END IF;

  IF amount IS NULL OR amount <= 0 THEN
    RAISE EXCEPTION 'deduct_credits: invalid amount.';
  END IF;

  SELECT COALESCE(value_int, 5000)
  INTO daily_cap
  FROM public.app_config
  WHERE key = 'daily_allowance_cents';

  daily_cap := COALESCE(daily_cap, 5000);

  SELECT credits, last_daily_reset
  INTO current_credits, last_reset
  FROM public.profiles
  WHERE id = $1
  FOR UPDATE;

  IF current_credits IS NULL THEN
    RAISE EXCEPTION 'User not found.';
  END IF;

  -- Lazy daily reset: top up to database daily_allowance_cents once per UTC day
  IF last_reset IS NULL OR last_reset < CURRENT_DATE THEN
    current_credits := GREATEST(current_credits, daily_cap);
    UPDATE public.profiles
    SET credits = current_credits,
        last_daily_reset = CURRENT_DATE
    WHERE id = $1;
  END IF;

  IF current_credits < amount THEN
    RAISE EXCEPTION 'Insufficient credits.';
  END IF;

  UPDATE public.profiles
  SET credits = current_credits - amount,
      total_credits_spent = COALESCE(total_credits_spent, 0) + amount
  WHERE id = $1;

  INSERT INTO public.credit_transactions (user_id, amount, type, description)
  VALUES ($1, -amount, 'usage', 'Flashcard generation');

  INSERT INTO public.daily_credit_usage (user_id, date, credits_used)
  VALUES ($1, CURRENT_DATE, amount)
  ON CONFLICT (user_id, date)
  DO UPDATE SET credits_used = public.daily_credit_usage.credits_used + amount;
END;
$$;
