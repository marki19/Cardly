-- =============================================
-- Phase 1: Migrate is_admin boolean → role TEXT
-- Phase 3: AI generation usage logging table
-- Phase 4: Push notification tokens table
-- =============================================

-- 1. Add role column to profiles (default 'user')
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'user';

-- 2. Migrate existing is_admin boolean values to role
UPDATE public.profiles SET role = 'admin' WHERE is_admin = true;
UPDATE public.profiles SET role = 'user' WHERE is_admin = false OR is_admin IS NULL;

-- 3. AI Generations logging table
CREATE TABLE IF NOT EXISTS public.ai_generations (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  flashcard_count INT DEFAULT 0,
  status TEXT DEFAULT 'success',
  error_message TEXT,
  is_byok BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.ai_generations ENABLE ROW LEVEL SECURITY;

-- Users can read their own usage
CREATE POLICY "Users read own ai_generations"
  ON public.ai_generations FOR SELECT
  USING (auth.uid() = user_id);

-- Service role (edge functions) can insert
CREATE POLICY "Service role inserts ai_generations"
  ON public.ai_generations FOR INSERT
  WITH CHECK (true);

-- 4. Push tokens table
CREATE TABLE IF NOT EXISTS public.push_tokens (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  token TEXT NOT NULL,
  platform TEXT DEFAULT 'android',
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(user_id, token)
);

ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own push_tokens"
  ON public.push_tokens FOR ALL
  USING (auth.uid() = user_id);

-- 5. Notification history table (for admin dashboard)
CREATE TABLE IF NOT EXISTS public.notification_history (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  sent_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT DEFAULT 'all',
  recipient_count INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.notification_history ENABLE ROW LEVEL SECURITY;

-- Only admins read via service_role in edge functions
-- No direct client access needed
