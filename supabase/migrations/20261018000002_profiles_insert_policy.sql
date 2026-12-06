-- =============================================
-- Add INSERT policy for profiles table.
--
-- RLS was enabled on profiles with only SELECT and UPDATE policies.
-- No INSERT policy meant the anonymous sign-in upsert in LoginScreen.tsx
-- was relying on implicit denial, causing silent failures for new users.
-- Users may only create a profile row for their own auth.uid().
-- =============================================

DROP POLICY IF EXISTS "Users insert own profile" ON public.profiles;
CREATE POLICY "Users insert own profile"
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);
