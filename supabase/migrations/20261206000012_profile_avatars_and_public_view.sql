-- ============================================================================
-- Migration: Store Google avatar_url on public.profiles & add public profile view RPC
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;

-- Allow authenticated users to include avatar_url on initial profile INSERT
GRANT INSERT (id, username, display_name, avatar_url) ON public.profiles TO authenticated;

-- Recreate directory RPCs with avatar_url included
DROP FUNCTION IF EXISTS public.search_public_profiles(TEXT, INT);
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
    p.avatar_url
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

REVOKE ALL ON FUNCTION public.search_public_profiles(TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_public_profiles(TEXT, INT) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.get_public_profiles(UUID[]);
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
SET search_path = public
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
    p.avatar_url
  FROM public.profiles p
  WHERE p.id = ANY(p_ids);
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_profiles(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_public_profiles(UUID[]) TO authenticated, service_role;

-- Public profile view RPC (non-sensitive stats only)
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
SET search_path = public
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
    p.avatar_url,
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
  WHERE p.id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_user_public_profile(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_public_profile(UUID) TO authenticated, service_role;
