-- Page comments stay with their sheet when pages are added, moved or deleted.
--
-- A comment only knew its page number, so a page added above it left it on
-- the wrong sheet. Now it also carries its sheet's own key (the page list's
-- identity: src/utils/commentSheets.js). The screens place it by that key;
-- page_number is kept up to date beside it for everything that only reads a
-- number (the mention e-mail, exports, older apps).
--
-- Only adds: two columns, one function, one trigger. An old row has no key
-- and is read by its page_number, until an open document gives it one.

ALTER TABLE public.mark_comments
  ADD COLUMN IF NOT EXISTS sheet_key text,
  ADD COLUMN IF NOT EXISTS sheet_gone boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mark_comments_sheet_key_length') THEN
    ALTER TABLE public.mark_comments ADD CONSTRAINT mark_comments_sheet_key_length
      CHECK (sheet_key IS NULL OR char_length(sheet_key) BETWEEN 1 AND 200);
  END IF;
END;
$$;

-- p_keys    { comment id: sheet key } for comments that have none yet.
-- p_sheets  the document's sheets now, in page order: every comment with a
--           key gets that sheet's page number, or is marked gone.
-- p_pages   { comment id: page number, 0 = its page was deleted } for a
--           document whose pages have no keys (its PDF is rewritten instead).
-- Returns how many rows changed.
CREATE OR REPLACE FUNCTION public.place_mark_comments(
  p_document_id uuid,
  p_sheets text[] DEFAULT NULL,
  p_keys jsonb DEFAULT '{}',
  p_pages jsonb DEFAULT '{}'
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_changed integer := 0;
  v_rows integer;
  v_base text;
BEGIN
  -- Someone who may comment names the sheet of a comment; moving all of them
  -- goes with changing the pages, which takes an editor.
  IF auth.uid() IS NULL OR NOT COALESCE(public.user_can_access_document(p_document_id, 'commenter'), false) THEN
    RAISE EXCEPTION 'Document not found' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(cardinality(p_sheets), 0) > 20000 THEN
    RAISE EXCEPTION 'Too many pages' USING ERRCODE = '22023';
  END IF;
  v_base := split_part(p_sheets[1], '|', 1);

  -- A key made for other PDF bytes says nothing about these pages.
  UPDATE public.mark_comments c
     SET sheet_key = k.value
    FROM jsonb_each_text(COALESCE(p_keys, '{}')) AS k
   WHERE c.document_id = p_document_id
     AND c.id::text = k.key
     AND k.value = ANY (p_sheets)
     AND (c.sheet_key IS NULL OR split_part(c.sheet_key, '|', 1) <> v_base);
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  v_changed := v_changed + v_rows;

  IF NOT COALESCE(public.user_can_access_document(p_document_id, 'editor'), false) THEN
    RETURN v_changed;
  END IF;

  IF p_sheets IS NOT NULL THEN
    UPDATE public.mark_comments c
       SET page_number = COALESCE(at.page, c.page_number), sheet_gone = at.page IS NULL
      FROM (
        SELECT m.id, array_position(p_sheets, m.sheet_key) AS page
          FROM public.mark_comments m
         WHERE m.document_id = p_document_id AND split_part(m.sheet_key, '|', 1) = v_base
      ) AS at
     WHERE c.id = at.id
       AND (c.sheet_gone IS DISTINCT FROM (at.page IS NULL) OR (at.page IS NOT NULL AND c.page_number <> at.page));
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_changed := v_changed + v_rows;
  END IF;

  UPDATE public.mark_comments c
     SET page_number = CASE WHEN k.value::integer > 0 THEN k.value::integer ELSE c.page_number END,
         sheet_gone = k.value::integer < 1
    FROM jsonb_each_text(COALESCE(p_pages, '{}')) AS k
   WHERE c.document_id = p_document_id
     AND c.id::text = k.key
     AND k.value ~ '^[0-9]{1,6}$';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_changed + v_rows;
END;
$$;
REVOKE ALL ON FUNCTION public.place_mark_comments(uuid, text[], jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_mark_comments(uuid, text[], jsonb, jsonb) TO authenticated;

-- A new version starts from the pages that are there: a comment whose page
-- was deleted is not copied onto it (it would land on another page).
CREATE OR REPLACE FUNCTION public.mark_comments_skip_gone_sheet()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.mark_comments c WHERE c.id = NEW.carried_from AND c.sheet_gone) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_comments_skip_gone_sheet() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS mark_comments_a_skip_gone_sheet ON public.mark_comments;
CREATE TRIGGER mark_comments_a_skip_gone_sheet
  BEFORE INSERT ON public.mark_comments
  FOR EACH ROW
  WHEN (NEW.carried_from IS NOT NULL)
  EXECUTE FUNCTION public.mark_comments_skip_gone_sheet();
