-- ============================================================================
-- Migration: Restore INSERT / UPDATE / DELETE RLS policies on public.conversations
-- (20261004120002_rls_security.sql dropped "Users can create conversations"
-- without recreating an INSERT policy, blocking new chats between friends.)
-- ============================================================================

DROP POLICY IF EXISTS "Users can create conversations" ON public.conversations;
DROP POLICY IF EXISTS "Users create friend conversations" ON public.conversations;
CREATE POLICY "Users create friend conversations"
  ON public.conversations FOR INSERT
  TO authenticated
  WITH CHECK (
    (auth.uid() = user1_id OR auth.uid() = user2_id)
    AND user1_id <> user2_id
    AND EXISTS (
      SELECT 1 FROM public.friends f
      WHERE (f.user_id1 = user1_id AND f.user_id2 = user2_id)
         OR (f.user_id1 = user2_id AND f.user_id2 = user1_id)
    )
  );

DROP POLICY IF EXISTS "Users update own conversations" ON public.conversations;
CREATE POLICY "Users update own conversations"
  ON public.conversations FOR UPDATE
  TO authenticated
  USING (auth.uid() = user1_id OR auth.uid() = user2_id)
  WITH CHECK (auth.uid() = user1_id OR auth.uid() = user2_id);

DROP POLICY IF EXISTS "Users delete own conversations" ON public.conversations;
CREATE POLICY "Users delete own conversations"
  ON public.conversations FOR DELETE
  TO authenticated
  USING (auth.uid() = user1_id OR auth.uid() = user2_id);
