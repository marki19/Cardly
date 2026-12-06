-- $100.00/day Allowance stored as integer cents (10000 cents = $100.00)
ALTER TABLE public.profiles
  ALTER COLUMN credits SET DEFAULT 10000;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS last_daily_reset DATE DEFAULT CURRENT_DATE;

UPDATE public.profiles
SET credits = GREATEST(COALESCE(credits, 0), 10000),
    last_daily_reset = CURRENT_DATE;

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

  IF amount IS NULL OR amount <= 0 THEN
    RAISE EXCEPTION 'deduct_credits: invalid amount.';
  END IF;

  SELECT credits, last_daily_reset
  INTO current_credits, last_reset
  FROM public.profiles
  WHERE id = $1
  FOR UPDATE;

  IF current_credits IS NULL THEN
    RAISE EXCEPTION 'User not found.';
  END IF;

  -- Lazy daily reset: top up to $100.00 (10000 cents) once per UTC day
  IF last_reset IS NULL OR last_reset < CURRENT_DATE THEN
    current_credits := GREATEST(current_credits, 10000);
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

CREATE OR REPLACE FUNCTION public.refund_credit(p_user_id UUID, p_amount INT DEFAULT 1)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  refund_amt INT := GREATEST(COALESCE(p_amount, 1), 1);
BEGIN
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    RAISE EXCEPTION 'refund_credit: permission denied.';
  END IF;

  UPDATE public.profiles
  SET credits = credits + refund_amt,
      total_credits_spent = GREATEST(COALESCE(total_credits_spent, 0) - refund_amt, 0)
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'refund_credit: user not found.';
  END IF;

  INSERT INTO public.credit_transactions (user_id, amount, type, description)
  VALUES (p_user_id, refund_amt, 'refund', 'Flashcard generation failed');

  UPDATE public.daily_credit_usage
  SET credits_used = GREATEST(credits_used - refund_amt, 0)
  WHERE user_id = p_user_id AND date = CURRENT_DATE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.refund_credit(UUID, INT) FROM public;
REVOKE EXECUTE ON FUNCTION public.refund_credit(UUID, INT) FROM anon;
REVOKE EXECUTE ON FUNCTION public.refund_credit(UUID, INT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.refund_credit(UUID, INT) TO service_role;
