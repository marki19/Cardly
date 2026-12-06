-- Per-user generation cooldown: 1 generation per 10 minutes (600 seconds)
CREATE TABLE IF NOT EXISTS public.generation_rate_limits (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  last_generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.generation_rate_limits ENABLE ROW LEVEL SECURITY;

-- Atomically checks cooldown and stamps last_generated_at if allowed.
-- Returns 0 when allowed, or remaining cooldown seconds (> 0) when rate-limited.
CREATE OR REPLACE FUNCTION public.check_generation_cooldown(
  p_user_id UUID,
  p_cooldown_seconds INT DEFAULT 600
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  last_ts TIMESTAMPTZ;
  elapsed_secs INT;
  remaining_secs INT;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN p_cooldown_seconds;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('gen_cd:' || p_user_id::text));

  SELECT last_generated_at
  INTO last_ts
  FROM public.generation_rate_limits
  WHERE user_id = p_user_id;

  IF last_ts IS NOT NULL THEN
    elapsed_secs := FLOOR(EXTRACT(EPOCH FROM (NOW() - last_ts)))::INT;
    IF elapsed_secs < p_cooldown_seconds THEN
      remaining_secs := GREATEST(p_cooldown_seconds - elapsed_secs, 1);
      RETURN remaining_secs;
    END IF;
  END IF;

  INSERT INTO public.generation_rate_limits (user_id, last_generated_at)
  VALUES (p_user_id, NOW())
  ON CONFLICT (user_id)
  DO UPDATE SET last_generated_at = EXCLUDED.last_generated_at;

  RETURN 0;
END;
$$;

-- Clears cooldown if generation failed before delivering flashcards.
CREATE OR REPLACE FUNCTION public.clear_generation_cooldown(p_user_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;

  DELETE FROM public.generation_rate_limits
  WHERE user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.check_generation_cooldown(UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_generation_cooldown(UUID, INT) TO service_role;

REVOKE ALL ON FUNCTION public.clear_generation_cooldown(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_generation_cooldown(UUID) TO service_role;
