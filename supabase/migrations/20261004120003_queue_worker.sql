-- =============================================
-- QUEUE WORKER: Claim jobs safely with FOR UPDATE SKIP LOCKED
-- =============================================

-- Function to claim the next pending queue job atomically
CREATE OR REPLACE FUNCTION public.claim_next_queue_job()
RETURNS TABLE (
  id UUID,
  user_id UUID,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Auto-cleanup stale jobs first
  PERFORM public.auto_cleanup_queue();

  -- Claim the oldest pending job atomically
  RETURN QUERY
  UPDATE public.generation_queue
  SET status = 'processing',
      updated_at = now()
  WHERE id = (
    SELECT q.id
    FROM public.generation_queue q
    WHERE q.status = 'pending'
    ORDER BY q.created_at ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  )
  RETURNING generation_queue.id, generation_queue.user_id, generation_queue.created_at;
END;
$$;

-- Function to get the current queue position for a user
CREATE OR REPLACE FUNCTION public.get_queue_position(target_user_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  position INTEGER;
BEGIN
  PERFORM public.auto_cleanup_queue();

  -- Count pending jobs ahead of this user
  SELECT COUNT(*) INTO position
  FROM public.generation_queue
  WHERE status = 'pending'
    AND user_id = target_user_id;

  RETURN COALESCE(position, 0);
END;
$$;

-- Function to complete a queue job (used by worker)
CREATE OR REPLACE FUNCTION public.complete_queue_job(job_id UUID, result_data JSONB DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.generation_queue
  SET status = 'completed',
      updated_at = now()
  WHERE id = job_id;
END;
$$;

-- Function to fail a queue job (used by worker)
CREATE OR REPLACE FUNCTION public.fail_queue_job(job_id UUID, error_message TEXT DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.generation_queue
  SET status = 'failed',
      updated_at = now()
  WHERE id = job_id;
END;
$$;

-- Grant execute permissions
REVOKE EXECUTE ON FUNCTION public.claim_next_queue_job() FROM public;
REVOKE EXECUTE ON FUNCTION public.claim_next_queue_job() FROM anon;
GRANT EXECUTE ON FUNCTION public.claim_next_queue_job() TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_queue_job() TO service_role;

REVOKE EXECUTE ON FUNCTION public.get_queue_position(UUID) FROM public;
REVOKE EXECUTE ON FUNCTION public.get_queue_position(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_queue_position(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_queue_position(UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.complete_queue_job(UUID, JSONB) FROM public;
REVOKE EXECUTE ON FUNCTION public.complete_queue_job(UUID, JSONB) FROM anon;
GRANT EXECUTE ON FUNCTION public.complete_queue_job(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_queue_job(UUID, JSONB) TO service_role;

REVOKE EXECUTE ON FUNCTION public.fail_queue_job(UUID, TEXT) FROM public;
REVOKE EXECUTE ON FUNCTION public.fail_queue_job(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.fail_queue_job(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fail_queue_job(UUID, TEXT) TO service_role;