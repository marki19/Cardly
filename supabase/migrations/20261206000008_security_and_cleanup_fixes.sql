-- 1. P0: Prevent cross-user R2 IDOR on shared_r2_assets
CREATE OR REPLACE FUNCTION public.validate_shared_r2_grant()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.storage_path LIKE NEW.sender_id::text || '/%' THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.shared_r2_assets s
    WHERE s.recipient_id = NEW.sender_id
      AND s.storage_path = NEW.storage_path
  ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'shared_r2_assets: sender has no access to %', NEW.storage_path;
END;
$$;

DROP TRIGGER IF EXISTS validate_shared_r2_grant ON public.shared_r2_assets;
CREATE TRIGGER validate_shared_r2_grant
  BEFORE INSERT ON public.shared_r2_assets
  FOR EACH ROW EXECUTE FUNCTION public.validate_shared_r2_grant();

-- 2. P1: Ensure new guests start with $1.00 (100 cents) instead of the $10.00 column default
CREATE OR REPLACE FUNCTION public.set_initial_profile_allowance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_guest BOOLEAN := FALSE;
  target_cents INTEGER;
BEGIN
  SELECT COALESCE(u.is_anonymous, FALSE)
  INTO is_guest
  FROM auth.users u
  WHERE u.id = NEW.id;

  SELECT COALESCE(value_int, CASE WHEN is_guest THEN 100 ELSE 1000 END)
  INTO target_cents
  FROM public.app_config
  WHERE key = CASE WHEN is_guest THEN 'guest_daily_allowance_cents' ELSE 'daily_allowance_cents' END;

  target_cents := COALESCE(target_cents, CASE WHEN is_guest THEN 100 ELSE 1000 END);

  IF is_guest THEN
    NEW.credits := target_cents;
  ELSE
    NEW.credits := COALESCE(NEW.credits, target_cents);
  END IF;
  NEW.last_daily_reset := COALESCE(NEW.last_daily_reset, (NOW() AT TIME ZONE 'UTC')::DATE);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_initial_profile_allowance ON public.profiles;
CREATE TRIGGER set_initial_profile_allowance
  BEFORE INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_initial_profile_allowance();

-- 3. Drop dead 1-arg refund_credit(UUID) overload (2-arg refund_credit(UUID, INT) remains)
DROP FUNCTION IF EXISTS public.refund_credit(UUID);

-- 4. Lock auto_cleanup_queue to service_role only
REVOKE ALL ON FUNCTION public.auto_cleanup_queue() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_cleanup_queue() TO service_role;
