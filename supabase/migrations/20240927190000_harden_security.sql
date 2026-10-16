-- 1. Fix: function_search_path_mutable & anon_security_definer_function_executable for deduct_credits
CREATE OR REPLACE FUNCTION public.deduct_credits(user_id UUID, amount INT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.admin_credits
  SET credits = credits - amount
  WHERE admin_credits.user_id = $1 AND credits >= amount;
  
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Insufficient credits.';
  END IF;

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

-- 2. Fix: function_search_path_mutable & anon_security_definer_function_executable for process_next_in_queue
ALTER FUNCTION public.process_next_in_queue() SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.process_next_in_queue() FROM public;
REVOKE EXECUTE ON FUNCTION public.process_next_in_queue() FROM anon;
GRANT EXECUTE ON FUNCTION public.process_next_in_queue() TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_next_in_queue() TO service_role;

-- 3. Fix: anon_security_definer_function_executable for rls_auto_enable
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM public;
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM anon;
GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO authenticated;
GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO service_role;
