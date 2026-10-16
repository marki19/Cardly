-- Rename admin_tokens to admin_credits
ALTER TABLE IF EXISTS public.admin_tokens RENAME TO admin_credits;
ALTER TABLE IF EXISTS public.admin_credits RENAME COLUMN tokens TO credits;

-- Rename daily_token_usage to daily_credit_usage
ALTER TABLE IF EXISTS public.daily_token_usage RENAME TO daily_credit_usage;
ALTER TABLE IF EXISTS public.daily_credit_usage RENAME COLUMN tokens_used TO credits_used;

-- Create the new RPC function for credits
CREATE OR REPLACE FUNCTION deduct_credits(user_id UUID, amount INT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Deduct credits from admin_credits table
  UPDATE public.admin_credits
  SET credits = credits - amount
  WHERE admin_credits.user_id = $1 AND credits >= amount;
  
  -- If no rows were updated, they didn't have enough credits
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Insufficient credits.';
  END IF;

  -- Log the usage for today
  INSERT INTO public.daily_credit_usage (user_id, date, credits_used)
  VALUES ($1, CURRENT_DATE, amount)
  ON CONFLICT (user_id, date) 
  DO UPDATE SET credits_used = daily_credit_usage.credits_used + amount;
  
END;
$$;

-- Drop the old function
DROP FUNCTION IF EXISTS deduct_tokens(UUID, INT);
