-- Create the admin_credits table if it does not exist
CREATE TABLE IF NOT EXISTS public.admin_credits (
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  credits INT NOT NULL DEFAULT 100
);

-- Enable RLS
ALTER TABLE public.admin_credits ENABLE ROW LEVEL SECURITY;

-- Allow users to read their own credits
CREATE POLICY "Users can read their own credits" 
ON public.admin_credits 
FOR SELECT 
USING (auth.uid() = user_id);

-- Ensure all existing users have an admin_credits row with at least 100 credits
INSERT INTO public.admin_credits (user_id, credits)
SELECT id, 100 FROM auth.users
ON CONFLICT (user_id) DO NOTHING;

-- Create a trigger to automatically give 100 credits to new users
CREATE OR REPLACE FUNCTION public.handle_new_user_credits()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.admin_credits (user_id, credits)
  VALUES (new.id, 100)
  ON CONFLICT DO NOTHING;
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger for auth.users
DROP TRIGGER IF EXISTS on_auth_user_created_credits ON auth.users;
CREATE TRIGGER on_auth_user_created_credits
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user_credits();
