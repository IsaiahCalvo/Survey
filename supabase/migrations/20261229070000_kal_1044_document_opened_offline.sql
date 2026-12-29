-- KAL-1044: a document opened with no signal keeps its Last opened.
-- The device sends the open once the server is back, with the time it
-- happened. A device clock set ahead cannot pin a document to the top (never
-- later than the server's own time), and an older open never moves it back.
CREATE OR REPLACE FUNCTION public.mark_document_opened_at(p_document_id uuid, p_opened_at timestamptz)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_at timestamptz := least(coalesce(p_opened_at, now()), now());
BEGIN
  IF v_user IS NULL OR public.is_guest_session() THEN
    RETURN NULL;
  END IF;
  IF NOT public.user_can_access_document(p_document_id, 'viewer') THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.document_opens AS o (user_id, document_id, opened_at)
  VALUES (v_user, p_document_id, v_at)
  ON CONFLICT (user_id, document_id) DO UPDATE SET opened_at = greatest(o.opened_at, EXCLUDED.opened_at)
  RETURNING o.opened_at INTO v_at;
  RETURN v_at;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_document_opened_at(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_document_opened_at(uuid, timestamptz) TO authenticated;
