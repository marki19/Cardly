-- 1. Add updated_at to generation_queue
ALTER TABLE public.generation_queue ADD COLUMN IF NOT EXISTS updated_at timestamp DEFAULT now();

-- 2. Trigger to auto-update updated_at
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS set_updated_at ON public.generation_queue;
CREATE TRIGGER set_updated_at
BEFORE UPDATE ON public.generation_queue
FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- 3. Create a function to clean up old queue items (stuck processing or just old)
CREATE OR REPLACE FUNCTION auto_cleanup_queue()
RETURNS void AS $$
DECLARE
  deleted_processing int;
BEGIN
  -- If something has been 'processing' for more than 2 minutes, it's definitely stuck (functions max out at 60s usually).
  -- We delete it to free up the queue.
  WITH deleted AS (
    DELETE FROM public.generation_queue 
    WHERE status = 'processing' AND updated_at < now() - interval '2 minutes'
    RETURNING id
  )
  SELECT count(*) INTO deleted_processing FROM deleted;

  -- If we deleted stuck processing rows, we should wake up the next pending ones.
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

  -- Delete completed and failed ones immediately to keep the database clean
  DELETE FROM public.generation_queue WHERE status IN ('completed', 'failed');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
