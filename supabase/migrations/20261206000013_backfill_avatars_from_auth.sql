-- ============================================================================
-- Migration: Backfill profiles.avatar_url from auth.users.raw_user_meta_data
-- and fallback to auth.users metadata inside public profile RPCs.
-- ============================================================================

UPDATE public.profiles p
SET avatar_url = COALESCE(
  NULLIF(u.raw_user_meta_data->>'avatar_url', ''),
  NULLIF(u.raw_user_meta_data->>'picture', '')
)
FROM auth.users u
WHERE u.id = p.id
  AND (p.avatar_url IS NULL OR p.avatar_url = '')
  AND COALESCE(
    NULLIF(u.raw_user_meta_data->>'avatar_url', ''),
    NULLIF(u.raw_user_meta_data->>'picture', '')
  ) IS NOT NULL;

CREATE OR REPLACE FUNCTION public.search_public_profiles(
  p_query TEXT DEFAULT '',
  p_limit INT DEFAULT 15
)
RETURNS TABLE (
  id UUID,
  display_name TEXT,
  username TEXT,
  avatar_url TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_query TEXT := COALESCE(trim(p_query), '');
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 15), 1), 50);
BEGIN
  IF v_caller IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.display_name,
    p.username,
    COALESCE(
      NULLIF(p.avatar_url, ''),
      NULLIF(u.raw_user_meta_data->>'avatar_url', ''),
      NULLIF(u.raw_user_meta_data->>'picture', '')
    ) AS avatar_url
  FROM public.profiles p
  INNER JOIN auth.users u ON u.id = p.id
  WHERE p.id <> v_caller
    AND COALESCE(u.is_anonymous, FALSE) = FALSE
    AND COALESCE(NULLIF(trim(p.display_name), ''), NULLIF(trim(p.username), '')) IS NOT NULL
    AND (
      v_query = ''
      OR p.username ILIKE '%' || v_query || '%'
      OR p.display_name ILIKE '%' || v_query || '%'
    )
  ORDER BY p.display_name NULLS LAST, p.username NULLS LAST
  LIMIT v_limit;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_public_profiles(
  p_ids UUID[]
)
RETURNS TABLE (
  id UUID,
  display_name TEXT,
  username TEXT,
  avatar_url TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_ids IS NULL OR array_length(p_ids, 1) IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.display_name,
    p.username,
    COALESCE(
      NULLIF(p.avatar_url, ''),
      NULLIF(u.raw_user_meta_data->>'avatar_url', ''),
      NULLIF(u.raw_user_meta_data->>'picture', '')
    ) AS avatar_url
  FROM public.profiles p
  LEFT JOIN auth.users u ON u.id = p.id
  WHERE p.id = ANY(p_ids);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_user_public_profile(
  p_user_id UUID
)
RETURNS TABLE (
  id UUID,
  display_name TEXT,
  username TEXT,
  avatar_url TEXT,
  streak_count INT,
  friends_count BIGINT,
  cards_mastered BIGINT,
  sessions_count BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.display_name,
    p.username,
    COALESCE(
      NULLIF(p.avatar_url, ''),
      NULLIF(u.raw_user_meta_data->>'avatar_url', ''),
      NULLIF(u.raw_user_meta_data->>'picture', '')
    ) AS avatar_url,
    COALESCE(p.streak_count, 0) AS streak_count,
    (
      SELECT COUNT(*)
      FROM public.friends f
      WHERE f.user_id1 = p.id OR f.user_id2 = p.id
    ) AS friends_count,
    (
      SELECT COUNT(*)
      FROM public.user_progress up
      WHERE up.user_id = p.id
    ) AS cards_mastered,
    (
      SELECT COUNT(*)
      FROM public.credit_transactions ct
      WHERE ct.user_id = p.id AND ct.type = 'usage'
    ) AS sessions_count
  FROM public.profiles p
  LEFT JOIN auth.users u ON u.id = p.id
  WHERE p.id = p_user_id;
END;
$$;
