-- Add streak syncing columns to profiles table

ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS streak_count INTEGER DEFAULT 0,
ADD COLUMN IF NOT EXISTS streak_data JSONB DEFAULT '{}'::jsonb;
