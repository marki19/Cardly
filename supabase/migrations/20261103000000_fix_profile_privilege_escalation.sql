-- =============================================
-- Close privilege escalation on public.profiles.
--
-- RLS is row-level. "Users update own profile" only checks auth.uid() = id,
-- so any signed-in user could run
--     supabase.from('profiles').update({ is_admin: true, credits: 999999 })
-- and promote themselves. That also defeats the admin checks inside
-- generate-flashcards, admin-action and the "Admin manage queue" policy,
-- because they all read profiles.is_admin.
--
-- "Users insert own profile" has the same shape, so a user could insert a
-- profile row with arbitrary credits.
--
-- Fix is two-part:
--   1. Column-level INSERT grant: clients may only insert the columns the
--      app actually sends (LoginScreen.tsx upserts `{ id }`). The table
--      default for `credits` still applies.
--   2. BEFORE UPDATE trigger that pins the money/authority columns to their
--      current values for client callers.
--
-- SECURITY DEFINER functions (deduct_credits, grant_credits, ...) and the
-- edge functions' service_role client keep working: under SECURITY DEFINER
-- `current_user` is the function owner, not `authenticated`, and service_role
-- is never `authenticated`/`anon`. This matches the existing idiom in
-- 20261018000003_harden_rpc_functions.sql.
-- =============================================

-- ── 1. Clients may not choose their own credits on INSERT ─────────────────
REVOKE INSERT ON public.profiles FROM authenticated;
REVOKE INSERT ON public.profiles FROM anon;
GRANT INSERT (id, username, display_name) ON public.profiles TO authenticated;

-- ── 2. Pin money/authority columns on UPDATE ──────────────────────────────
CREATE OR REPLACE FUNCTION public.guard_profile_privileges()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Trusted callers: service_role (edge functions) and SECURITY DEFINER
  -- functions such as deduct_credits(), which updates credits on the user's
  -- behalf and must keep working.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN new;
  END IF;

  new.role := old.role;
  new.is_admin := old.is_admin;
  new.credits := old.credits;
  new.total_credits_spent := old.total_credits_spent;

  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS guard_profile_privileges ON public.profiles;
CREATE TRIGGER guard_profile_privileges
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileges();

-- ── 3. Retire the unused guest-credit faucet ──────────────────────────────
-- The app signs guests in with supabase.auth.signInAnonymously() and gives
-- them a normal profile row, so get_or_create_guest() and link_guest_to_user()
-- are never called by any client. Both are SECURITY DEFINER, both are granted
-- to `authenticated`, and get_or_create_guest() mints a 50-credit profile for
-- any UUID it is handed -- so anyone could call it in a loop for free credits.
REVOKE EXECUTE ON FUNCTION public.get_or_create_guest(UUID) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.link_guest_to_user(UUID, UUID) FROM authenticated;

-- link_guest_to_user() also had no ownership check: any caller could move a
-- guest's credits into any account. It is service_role-only now, but guard the
-- body too in case it is ever re-granted.
CREATE OR REPLACE FUNCTION public.link_guest_to_user(guest_uuid UUID, target_user_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  guest_profile_id UUID;
  guest_credits INTEGER;
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> target_user_id THEN
    RAISE EXCEPTION 'link_guest_to_user: permission denied.';
  END IF;

  SELECT user_id INTO guest_profile_id
  FROM public.guest_sessions
  WHERE guest_id = $1 AND is_active = true
  ORDER BY last_activity DESC
  LIMIT 1;

  IF guest_profile_id IS NULL THEN
    RAISE EXCEPTION 'No active guest session found.';
  END IF;

  SELECT credits INTO guest_credits FROM public.profiles WHERE id = guest_profile_id;

  -- Additive transfer, then zero the guest so a second call cannot repeat it.
  UPDATE public.profiles
  SET credits = credits + COALESCE(guest_credits, 0)
  WHERE id = target_user_id;

  UPDATE public.profiles
  SET credits = 0
  WHERE id = guest_profile_id;

  UPDATE public.guest_sessions
  SET is_active = false
  WHERE user_id = guest_profile_id;
END;
$$;

-- ── 4. messages: only post into a conversation you belong to ──────────────
-- The INSERT policy checked sender_id only, so a user could inject messages
-- into any conversation id, including ones they cannot read.
DROP POLICY IF EXISTS "Users insert own messages" ON public.messages;
CREATE POLICY "Users insert own messages"
  ON public.messages FOR INSERT
  WITH CHECK (
    auth.uid() = sender_id
    AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND (c.user1_id = auth.uid() OR c.user2_id = auth.uid())
    )
  );

-- ── 5. friend_requests: only the receiver may accept ──────────────────────
-- "FOR ALL" let the sender flip their own request to 'accepted'.
DROP POLICY IF EXISTS "Users manage own requests" ON public.friend_requests;
CREATE POLICY "Users send friend requests"
  ON public.friend_requests FOR INSERT
  WITH CHECK (auth.uid() = sender_id);
CREATE POLICY "Users view own friend requests"
  ON public.friend_requests FOR SELECT
  USING (auth.uid() = sender_id OR auth.uid() = receiver_id);
CREATE POLICY "Receivers answer friend requests"
  ON public.friend_requests FOR UPDATE
  USING (auth.uid() = receiver_id)
  WITH CHECK (auth.uid() = receiver_id);
CREATE POLICY "Users delete own friend requests"
  ON public.friend_requests FOR DELETE
  USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

-- ── 6. Pin search_path on the remaining SECURITY DEFINER helper ───────────
ALTER FUNCTION public.auto_cleanup_queue() SET search_path = public;
