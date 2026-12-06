-- Fix PL/pgSQL parameter vs column ambiguity on ON CONFLICT (user_id, date)
CREATE OR REPLACE FUNCTION public.deduct_credits(user_id UUID, amount INT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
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

  IF $2 IS NULL OR $2 <= 0 THEN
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

  IF current_credits < $2 THEN
    RAISE EXCEPTION 'Insufficient credits.';
  END IF;

  UPDATE public.profiles
  SET credits = current_credits - $2,
      total_credits_spent = COALESCE(total_credits_spent, 0) + $2
  WHERE id = $1;

  INSERT INTO public.credit_transactions (user_id, amount, type, description)
  VALUES ($1, -$2, 'usage', 'Flashcard generation');

  INSERT INTO public.daily_credit_usage (user_id, date, credits_used)
  VALUES ($1, CURRENT_DATE, $2)
  ON CONFLICT (user_id, date)
  DO UPDATE SET credits_used = public.daily_credit_usage.credits_used + EXCLUDED.credits_used;
END;
$$;
