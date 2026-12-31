-- KAL-1055: comments go where their page and their plan went.
--
-- A job sent again by Plot puts a drawing's plan at another spot, or makes a
-- drawing of each page of a long one. The marks followed. The comments did
-- not: a new version got them at the old spot, beside another room, and the
-- comments on a page that became a drawing of its own stayed on the old file.
--
-- bring_page_comments takes the threads named in p_spots, each with its page
-- (and spot, for one that sits on the page) on the other drawing:
--   { thread id: { "page": 1, "x": 100.5, "y": 200 } }
--   - From an older version they are copied, as carry_mark_comments does, and
--     the older version keeps its own as a record. A second run copies only
--     what is new, such as a reply somebody wrote there since.
--   - From a drawing still in use they move, with their replies, so a thread
--     is never on two drawings.
-- Only someone who can edit both drawings, both in one project, or both with
-- no project and the same owner. Nobody gets a second @mention e-mail.
--
-- Only adds: one function.

CREATE OR REPLACE FUNCTION public.bring_page_comments(
  p_from_document_id uuid,
  p_to_document_id uuid,
  p_spots jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_from public.documents;
  v_to public.documents;
  v_threads integer := 0;
  v_replies integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_from_document_id IS NULL OR p_to_document_id IS NULL OR p_from_document_id = p_to_document_id THEN
    RAISE EXCEPTION 'Two different documents are needed' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_spots) IS DISTINCT FROM 'object' OR pg_column_size(p_spots) > 4000000 THEN
    RAISE EXCEPTION 'The comments to bring are needed' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_from FROM public.documents WHERE id = p_from_document_id;
  SELECT * INTO v_to FROM public.documents WHERE id = p_to_document_id;
  -- Same answer for "no such row" and "not allowed": no existence oracle.
  IF v_from.id IS NULL OR v_to.id IS NULL
     OR NOT COALESCE(public.user_can_access_document(v_from.id, 'editor'), false)
     OR NOT COALESCE(public.user_can_access_document(v_to.id, 'editor'), false) THEN
    RAISE EXCEPTION 'Document not found' USING ERRCODE = '42501';
  END IF;
  -- With no project, two drawings have the same readers only by their owner.
  IF v_from.project_id IS DISTINCT FROM v_to.project_id
     OR (v_from.project_id IS NULL AND v_from.user_id IS DISTINCT FROM v_to.user_id) THEN
    RAISE EXCEPTION 'Both drawings must be in the same project' USING ERRCODE = '22023';
  END IF;

  IF v_from.superseded_by IS NULL THEN
    -- Its page went to a drawing of its own: the threads go along.
    WITH went AS (
      UPDATE public.mark_comments c
         SET document_id = v_to.id,
             page_number = GREATEST(1, COALESCE((s.value->>'page')::integer, c.page_number)),
             pin_x = CASE WHEN c.pin_x IS NULL THEN NULL ELSE LEAST(100000, GREATEST(0, COALESCE((s.value->>'x')::double precision, c.pin_x))) END,
             pin_y = CASE WHEN c.pin_y IS NULL THEN NULL ELSE LEAST(100000, GREATEST(0, COALESCE((s.value->>'y')::double precision, c.pin_y))) END,
             sheet_key = NULL
        FROM jsonb_each(p_spots) AS s
       WHERE c.document_id = v_from.id
         AND c.id::text = s.key
         AND c.thread_id IS NULL
         AND NOT c.sheet_gone
         -- The other drawing has this very thread already.
         AND NOT EXISTS (SELECT 1 FROM public.mark_comments t WHERE t.document_id = v_to.id AND t.carried_from = c.carried_from)
      RETURNING c.id, c.page_number, c.project_item_id
    ), listed AS (
      -- An Issue or a Task in the project's list names the drawing it is on now.
      UPDATE public.project_items i
         SET links = (
           SELECT COALESCE(jsonb_agg(DISTINCT CASE WHEN l.value->>'document_id' = v_from.id::text
                                          THEN jsonb_set(l.value, '{document_id}', to_jsonb(v_to.id::text)) ELSE l.value END), '[]')
             FROM jsonb_array_elements(i.links) AS l)
        FROM went
       WHERE i.id = went.project_item_id
      RETURNING 1
    ), replies AS (
      UPDATE public.mark_comments r
         SET document_id = v_to.id, page_number = went.page_number, sheet_key = NULL
        FROM went
       WHERE r.thread_id = went.id AND r.document_id = v_from.id
      RETURNING 1
    )
    SELECT (SELECT count(*) FROM went), (SELECT count(*) FROM replies) INTO v_threads, v_replies;
    RETURN v_threads + v_replies;
  END IF;

  -- Thread starts first, so replies can point at their copies.
  INSERT INTO public.mark_comments
    (document_id, thread_id, mark_id, page_number, author_id, body, mentions,
     created_at, edited_at, deleted_at, mentions_notified_at, carried_from,
     pin_x, pin_y, pin_kind, pin_status, pin_number, resolved_at, resolved_by)
  SELECT v_to.id, NULL, c.mark_id, GREATEST(1, COALESCE((s.value->>'page')::integer, c.page_number)), c.author_id, c.body, c.mentions,
         c.created_at, c.edited_at, c.deleted_at, COALESCE(c.mentions_notified_at, now()), c.id,
         CASE WHEN c.pin_x IS NULL THEN NULL ELSE LEAST(100000, GREATEST(0, COALESCE((s.value->>'x')::double precision, c.pin_x))) END,
         CASE WHEN c.pin_y IS NULL THEN NULL ELSE LEAST(100000, GREATEST(0, COALESCE((s.value->>'y')::double precision, c.pin_y))) END,
         c.pin_kind, c.pin_status, c.pin_number, c.resolved_at, c.resolved_by
    FROM public.mark_comments c
    JOIN jsonb_each(p_spots) AS s ON s.key = c.id::text
   WHERE c.document_id = v_from.id
     AND c.thread_id IS NULL
     AND (c.deleted_at IS NULL OR EXISTS (
           SELECT 1 FROM public.mark_comments r
            WHERE r.thread_id = c.id AND r.deleted_at IS NULL))
   ORDER BY c.created_at
  ON CONFLICT (document_id, carried_from) WHERE carried_from IS NOT NULL DO NOTHING;
  GET DIAGNOSTICS v_threads = ROW_COUNT;

  INSERT INTO public.mark_comments
    (document_id, thread_id, mark_id, page_number, author_id, body, mentions,
     created_at, edited_at, deleted_at, mentions_notified_at, carried_from)
  SELECT v_to.id, root.id, root.mark_id, root.page_number, c.author_id, c.body, c.mentions,
         c.created_at, c.edited_at, NULL, COALESCE(c.mentions_notified_at, now()), c.id
    FROM public.mark_comments c
    JOIN jsonb_each(p_spots) AS s ON s.key = c.thread_id::text
    JOIN public.mark_comments root
      ON root.document_id = v_to.id AND root.carried_from = c.thread_id
   WHERE c.document_id = v_from.id
     AND c.deleted_at IS NULL
   ORDER BY c.created_at
  ON CONFLICT (document_id, carried_from) WHERE carried_from IS NOT NULL DO NOTHING;
  GET DIAGNOSTICS v_replies = ROW_COUNT;

  RETURN v_threads + v_replies;
END;
$$;

REVOKE ALL ON FUNCTION public.bring_page_comments(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bring_page_comments(uuid, uuid, jsonb) TO authenticated;
