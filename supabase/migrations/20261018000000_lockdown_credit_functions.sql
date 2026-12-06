-- =============================================
-- Lock grant_credits and adjust_credits to service_role only.
--
-- These functions are called exclusively from the admin-action edge function,
-- which uses the service_role client and already enforces its own admin check.
-- Removing 'authenticated' access eliminates the bypass vector where any
-- authenticated user could call grant_credits(their_own_id, 9999, ..., any_admin_uuid).
-- =============================================

-- Remove authenticated access
REVOKE EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) FROM public;
REVOKE EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) FROM public;
REVOKE EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) TO service_role;

-- Harden the function body as defence-in-depth: reject calls from non-service contexts
-- even if a future migration accidentally re-grants the permission.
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
BEGIN
  -- Defence-in-depth: this function must only run in a service_role context
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    RAISE EXCEPTION 'grant_credits: permission denied.';
  END IF;

  UPDATE public.profiles
  SET credits = credits + amount
  WHERE id = target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user not found.';
  END IF;

  INSERT INTO public.credit_transactions (user_id, amount, type, description, created_by)
  VALUES (target_user_id, amount, 'grant', description, admin_user_id);
END;
$$;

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
  old_credits INTEGER;
BEGIN
  -- Defence-in-depth: this function must only run in a service_role context
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    RAISE EXCEPTION 'adjust_credits: permission denied.';
  END IF;

  SELECT credits INTO old_credits FROM public.profiles WHERE id = target_user_id;
  IF old_credits IS NULL THEN
    RAISE EXCEPTION 'Target user not found.';
  END IF;

  UPDATE public.profiles SET credits = new_total WHERE id = target_user_id;

  INSERT INTO public.credit_transactions (user_id, amount, type, description, created_by)
  VALUES (target_user_id, new_total - old_credits, 'admin_adjustment', description, admin_user_id);
END;
$$;

-- CREATE OR REPLACE keeps the existing ACL, but re-assert it so the lockdown
-- survives any future re-grant of the default PUBLIC EXECUTE privilege.
REVOKE EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) FROM public;
REVOKE EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) FROM public;
REVOKE EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.adjust_credits(UUID, INTEGER, TEXT, UUID) TO service_role;
