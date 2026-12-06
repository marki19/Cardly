-- 1. Remove per-user generation cooldown rate limit
DROP FUNCTION IF EXISTS public.check_generation_cooldown(UUID, INT);
DROP FUNCTION IF EXISTS public.clear_generation_cooldown(UUID);
DROP TABLE IF EXISTS public.generation_rate_limits;

-- 2. Database-driven daily allowances (resetting at 12:00 midnight UTC via CURRENT_DATE)
--    Logged-in users: $10.00/day (1000 cents)
--    Guest accounts (is_anonymous = true): $1.00/day (100 cents)
INSERT INTO public.app_config (key, value_int, description)
VALUES
  ('daily_allowance_cents', 1000, 'Daily free AI balance per logged-in user in cents ($10.00, resets 00:00 UTC)'),
  ('guest_daily_allowance_cents', 100, 'Daily free AI balance per guest account in cents ($1.00, resets 00:00 UTC)')
ON CONFLICT (key) DO UPDATE
SET value_int = EXCLUDED.value_int,
    description = EXCLUDED.description,
    updated_at = NOW();

ALTER TABLE public.profiles
  ALTER COLUMN credits SET DEFAULT 1000;

-- Align existing profiles with the new $10.00 / $1.00 tiers
UPDATE public.profiles p
SET credits = CASE
      WHEN COALESCE(u.is_anonymous, FALSE) THEN LEAST(COALESCE(p.credits, 100), 100)
      ELSE LEAST(COALESCE(p.credits, 1000), 1000)
    END,
    last_daily_reset = (NOW() AT TIME ZONE 'UTC')::DATE
FROM auth.users u
WHERE u.id = p.id
  AND COALESCE(p.is_admin, FALSE) = FALSE;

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
  today_utc DATE := (NOW() AT TIME ZONE 'UTC')::DATE;
  is_guest BOOLEAN := FALSE;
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

  SELECT COALESCE(u.is_anonymous, FALSE)
  INTO is_guest
  FROM auth.users u
  WHERE u.id = $1;

  SELECT COALESCE(value_int, CASE WHEN is_guest THEN 100 ELSE 1000 END)
  INTO daily_cap
  FROM public.app_config
  WHERE key = CASE WHEN is_guest THEN 'guest_daily_allowance_cents' ELSE 'daily_allowance_cents' END;

  daily_cap := COALESCE(daily_cap, CASE WHEN is_guest THEN 100 ELSE 1000 END);

  SELECT credits, last_daily_reset
  INTO current_credits, last_reset
  FROM public.profiles
  WHERE id = $1
  FOR UPDATE;

  IF current_credits IS NULL THEN
    RAISE EXCEPTION 'User not found.';
  END IF;

  -- Reset at 12:00 midnight UTC
  IF last_reset IS NULL OR last_reset < today_utc THEN
    current_credits := GREATEST(current_credits, daily_cap);
    UPDATE public.profiles
    SET credits = current_credits,
        last_daily_reset = today_utc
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
  VALUES ($1, today_utc, $2)
  ON CONFLICT (user_id, date)
  DO UPDATE SET credits_used = public.daily_credit_usage.credits_used + EXCLUDED.credits_used;
END;
$$;
