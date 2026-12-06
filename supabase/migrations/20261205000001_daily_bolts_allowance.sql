-- Daily Bolts Allowance (5 free generations/day, auto-resetting on first daily use)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS last_daily_reset DATE DEFAULT CURRENT_DATE;

CREATE OR REPLACE FUNCTION public.deduct_credits(user_id UUID, amount INT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_credits INTEGER;
  last_reset DATE;
  caller UUID;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    caller := auth.uid();
    IF caller IS NULL OR caller <> $1 THEN
      RAISE EXCEPTION 'deduct_credits: permission denied.';
    END IF;
  END IF;

  SELECT credits, last_daily_reset
  INTO current_credits, last_reset
  FROM public.profiles
  WHERE id = $1
  FOR UPDATE;

  IF current_credits IS NULL THEN
    RAISE EXCEPTION 'User not found.';
  END IF;

  -- Lazy daily reset: top up to 5 Daily Bolts once per UTC day
  IF last_reset IS NULL OR last_reset < CURRENT_DATE THEN
    current_credits := GREATEST(current_credits, 5);
    UPDATE public.profiles
    SET credits = current_credits,
        last_daily_reset = CURRENT_DATE
    WHERE id = $1;
  END IF;

  IF current_credits < amount THEN
    RAISE EXCEPTION 'Insufficient credits.';
  END IF;

  UPDATE public.profiles
  SET credits = credits - amount,
      total_credits_spent = total_credits_spent + amount
  WHERE id = $1;

  INSERT INTO public.credit_transactions (user_id, amount, type, description)
  VALUES ($1, -amount, 'usage', 'Flashcard generation');

  INSERT INTO public.daily_credit_usage (user_id, date, credits_used)
  VALUES ($1, CURRENT_DATE, amount)
  ON CONFLICT (user_id, date)
  DO UPDATE SET credits_used = daily_credit_usage.credits_used + amount;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.deduct_credits(UUID, INT) FROM public;
REVOKE EXECUTE ON FUNCTION public.deduct_credits(UUID, INT) FROM anon;
GRANT EXECUTE ON FUNCTION public.deduct_credits(UUID, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.deduct_credits(UUID, INT) TO service_role;
