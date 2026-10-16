-- Create table for tracking daily token usage
CREATE TABLE IF NOT EXISTS public.daily_token_usage (
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  date DATE DEFAULT CURRENT_DATE,
  tokens_used INT DEFAULT 0,
  PRIMARY KEY (user_id, date)
);

-- Enable RLS
ALTER TABLE public.daily_token_usage ENABLE ROW LEVEL SECURITY;

-- Allow users to read their own usage logs
CREATE POLICY "Users can read their own daily usage" 
ON public.daily_token_usage 
FOR SELECT 
USING (auth.uid() = user_id);

-- Drop and recreate the deduct_tokens function to also log usage
CREATE OR REPLACE FUNCTION deduct_tokens(user_id UUID, amount INT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Deduct tokens from admin_tokens table
  UPDATE public.admin_tokens
  SET tokens = tokens - amount
  WHERE admin_tokens.user_id = $1 AND tokens >= amount;
  
  -- If no rows were updated, they didn't have enough tokens
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Insufficient tokens.';
  END IF;

  -- Log the usage for today
  INSERT INTO public.daily_token_usage (user_id, date, tokens_used)
  VALUES ($1, CURRENT_DATE, amount)
  ON CONFLICT (user_id, date) 
  DO UPDATE SET tokens_used = daily_token_usage.tokens_used + amount;
  
END;
$$;
