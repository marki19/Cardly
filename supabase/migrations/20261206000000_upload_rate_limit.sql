-- Per-user upload rate limiting (10 files per 60 seconds)
CREATE TABLE IF NOT EXISTS public.upload_rate_limits (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_upload_rate_limits_user_created
  ON public.upload_rate_limits (user_id, created_at DESC);

ALTER TABLE public.upload_rate_limits ENABLE ROW LEVEL SECURITY;

-- Atomically prunes expired entries, checks current count, and records a new upload if allowed.
CREATE OR REPLACE FUNCTION public.check_and_record_upload(
  p_user_id UUID,
  p_limit INT DEFAULT 10,
  p_window_seconds INT DEFAULT 60
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  recent_count INT;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN FALSE;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_user_id::text));

  DELETE FROM public.upload_rate_limits
  WHERE user_id = p_user_id
    AND created_at < NOW() - make_interval(secs => p_window_seconds);

  SELECT COUNT(*)::INT
  INTO recent_count
  FROM public.upload_rate_limits
  WHERE user_id = p_user_id;

  IF recent_count >= p_limit THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.upload_rate_limits (user_id)
  VALUES (p_user_id);

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.check_and_record_upload(UUID, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_and_record_upload(UUID, INT, INT) TO service_role;
