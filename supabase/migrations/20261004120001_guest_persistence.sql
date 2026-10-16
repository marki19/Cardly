-- =============================================
-- GUEST ACCOUNT PERSISTENCE
-- Persistent guest IDs prevent new account per login
-- =============================================

-- 1. Add guest_id to profiles
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS guest_id UUID UNIQUE;

-- 2. Create guest_sessions table to track all guest sessions
CREATE TABLE IF NOT EXISTS public.guest_sessions (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  guest_id UUID NOT NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  last_activity TIMESTAMPTZ DEFAULT now(),
  is_active BOOLEAN DEFAULT true,
  CONSTRAINT guest_sessions_pkey PRIMARY KEY (id)
);

-- Index for quick lookup
CREATE INDEX IF NOT EXISTS idx_guest_sessions_guest_id ON public.guest_sessions(guest_id);
CREATE INDEX IF NOT EXISTS idx_guest_sessions_user_id ON public.guest_sessions(user_id);

-- 3. Enable RLS on guest_sessions
ALTER TABLE public.guest_sessions ENABLE ROW LEVEL SECURITY;

-- Users can view their own sessions
DROP POLICY IF EXISTS "Users view own guest_sessions" ON public.guest_sessions;
CREATE POLICY "Users view own guest_sessions"
  ON public.guest_sessions FOR SELECT
  USING (auth.uid() = user_id);

-- Service role can insert (for auth triggers)
DROP POLICY IF EXISTS "Service role inserts guest_sessions" ON public.guest_sessions;
CREATE POLICY "Service role inserts guest_sessions"
  ON public.guest_sessions FOR INSERT
  WITH CHECK (true);

-- 4. Function to get or create guest profile
CREATE OR REPLACE FUNCTION public.get_or_create_guest(guest_uuid UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  existing_profile UUID;
  new_profile UUID;
BEGIN
  -- Check if profile exists for this guest_id
  SELECT user_id INTO existing_profile
  FROM public.guest_sessions
  WHERE guest_id = $1 AND is_active = true
  ORDER BY last_activity DESC
  LIMIT 1;

  IF existing_profile IS NOT NULL THEN
    -- Update activity timestamp
    UPDATE public.guest_sessions
    SET last_activity = now()
    WHERE user_id = existing_profile;
    RETURN existing_profile;
  END IF;

  -- Create new profile for guest
  INSERT INTO public.profiles (id, username, credits)
  VALUES (gen_random_uuid(), 'Guest-' || SUBSTRING($1::TEXT FROM 1 FOR 8), 50)
  RETURNING id INTO new_profile;

  -- Create guest session
  INSERT INTO public.guest_sessions (guest_id, user_id, is_active)
  VALUES ($1, new_profile, true);

  RETURN new_profile;
END;
$$;

-- 5. Function to link guest to permanent user (when guest upgrades)
CREATE OR REPLACE FUNCTION public.link_guest_to_user(guest_uuid UUID, target_user_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  guest_profile_id UUID;
BEGIN
  -- Find the guest profile
  SELECT user_id INTO guest_profile_id
  FROM public.guest_sessions
  WHERE guest_id = $1 AND is_active = true
  ORDER BY last_activity DESC
  LIMIT 1;

  IF guest_profile_id IS NULL THEN
    RAISE EXCEPTION 'No active guest session found.';
  END IF;

  -- Transfer credits to permanent account (additive)
  UPDATE public.profiles
  SET credits = credits + (SELECT credits FROM public.profiles WHERE id = guest_profile_id)
  WHERE id = target_user_id;

  -- Mark guest session as inactive
  UPDATE public.guest_sessions
  SET is_active = false
  WHERE user_id = guest_profile_id;
END;
$$;

-- 6. Grant execute permissions
REVOKE EXECUTE ON FUNCTION public.get_or_create_guest(UUID) FROM public;
REVOKE EXECUTE ON FUNCTION public.get_or_create_guest(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_guest(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_or_create_guest(UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.link_guest_to_user(UUID, UUID) FROM public;
REVOKE EXECUTE ON FUNCTION public.link_guest_to_user(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.link_guest_to_user(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.link_guest_to_user(UUID, UUID) TO service_role;