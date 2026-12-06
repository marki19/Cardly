-- ============================================================================
-- Migration: Public Profile Directory RPCs for Find Friends & Inbox
-- Keeps public.profiles RLS strict (auth.uid() = id) so credits/roles stay
-- private, while letting authenticated users discover non-anonymous users
-- by id, display_name, and username.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.search_public_profiles(
  p_query TEXT DEFAULT '',
  p_limit INT DEFAULT 15
)
RETURNS TABLE (
  id UUID,
  display_name TEXT,
  username TEXT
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
    p.username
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

CREATE OR REPLACE FUNCTION public.get_public_profiles(
  p_ids UUID[]
)
RETURNS TABLE (
  id UUID,
  display_name TEXT,
  username TEXT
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
    p.username
  FROM public.profiles p
  WHERE p.id = ANY(p_ids);
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_profiles(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_public_profiles(UUID[]) TO authenticated, service_role;
