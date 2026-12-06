-- ============================================================================
-- Migration: Allow inserting accepted friendships & backfill accepted requests
-- ============================================================================

DROP POLICY IF EXISTS "Users can insert accepted friends" ON public.friends;
CREATE POLICY "Users can insert accepted friends"
  ON public.friends FOR INSERT
  TO authenticated
  WITH CHECK (
    (auth.uid() = user_id1 OR auth.uid() = user_id2)
    AND EXISTS (
      SELECT 1 FROM public.friend_requests fr
      WHERE fr.status = 'accepted'
        AND (
          (fr.sender_id = user_id1 AND fr.receiver_id = user_id2)
          OR (fr.sender_id = user_id2 AND fr.receiver_id = user_id1)
        )
    )
  );

-- Backfill friendships for requests that were already accepted while INSERT was blocked by RLS
INSERT INTO public.friends (user_id1, user_id2)
SELECT DISTINCT
  LEAST(sender_id, receiver_id),
  GREATEST(sender_id, receiver_id)
FROM public.friend_requests
WHERE status = 'accepted'
ON CONFLICT DO NOTHING;
