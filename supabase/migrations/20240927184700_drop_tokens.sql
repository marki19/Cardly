-- Drop old tokens column from profiles
ALTER TABLE IF EXISTS public.profiles DROP COLUMN IF EXISTS tokens;
