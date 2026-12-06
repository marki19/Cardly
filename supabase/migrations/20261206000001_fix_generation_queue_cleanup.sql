-- Clean up stuck processing (> 90s), stale pending/your_turn (> 3 min), and completed/failed rows.
CREATE OR REPLACE FUNCTION public.auto_cleanup_queue()
RETURNS void AS $$
DECLARE
  deleted_processing int;
BEGIN
  -- Any job stuck in 'processing' for > 90 seconds has stalled (edge function AI budget is 50s).
  WITH deleted AS (
    DELETE FROM public.generation_queue
    WHERE status = 'processing' AND updated_at < now() - interval '90 seconds'
    RETURNING id
  )
  SELECT count(*) INTO deleted_processing FROM deleted;

  -- Wake up the next pending jobs when stuck processing slots are freed.
  IF deleted_processing > 0 THEN
    UPDATE public.generation_queue
    SET status = 'your_turn'
    WHERE id IN (
      SELECT id FROM public.generation_queue
      WHERE status = 'pending'
      ORDER BY created_at ASC
      LIMIT deleted_processing
      FOR UPDATE SKIP LOCKED
    );
  END IF;

  -- Clean up completed, failed, and abandoned pending/your_turn rows (> 3 minutes old).
  DELETE FROM public.generation_queue
  WHERE status IN ('completed', 'failed')
     OR (status IN ('pending', 'your_turn') AND updated_at < now() - interval '3 minutes');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Immediately clear any pre-existing stuck rows left by earlier failures.
DELETE FROM public.generation_queue
WHERE status IN ('completed', 'failed')
   OR updated_at < now() - interval '90 seconds';
