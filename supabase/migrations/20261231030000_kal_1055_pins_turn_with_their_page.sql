-- KAL-1055: a page pin stays on its spot of the plan when its page is turned.
--
-- Turning a page changes the page list, not the PDF (utils/pageRecords.js), and
-- the marks on it turn along. A pin kept its x and y, so it stood beside another
-- room. pin_turn says how the page was turned when x and y were written, and the
-- screens draw the pin from that (utils/pinTurns.js). NULL: not known yet. The
-- first open document fills it in with the turn it shows.
--
-- Only adds: one column, one trigger, one function.

ALTER TABLE public.mark_comments ADD COLUMN IF NOT EXISTS pin_turn smallint;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mark_comments_pin_turn_quarter') THEN
    ALTER TABLE public.mark_comments ADD CONSTRAINT mark_comments_pin_turn_quarter
      CHECK (pin_turn IS NULL OR pin_turn IN (0, 90, 180, 270));
  END IF;
END;
$$;

-- A pin moved by an app that names no turn, or taken to another drawing, is
-- where its page shows it then.
CREATE OR REPLACE FUNCTION public.mark_comments_forget_pin_turn()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.pin_turn := NULL;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_comments_forget_pin_turn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS mark_comments_a_forget_pin_turn ON public.mark_comments;
CREATE TRIGGER mark_comments_a_forget_pin_turn
  BEFORE UPDATE OF pin_x, pin_y, document_id ON public.mark_comments
  FOR EACH ROW
  WHEN (NEW.pin_turn IS NOT NULL AND NEW.pin_turn IS NOT DISTINCT FROM OLD.pin_turn
        AND (NEW.pin_x, NEW.pin_y, NEW.document_id) IS DISTINCT FROM (OLD.pin_x, OLD.pin_y, OLD.document_id))
  EXECUTE FUNCTION public.mark_comments_forget_pin_turn();

-- p_pins  { pin id: { "turn": 90, "x": 10, "y": 20, "was": { "turn": 0, "x": .., "y": .. } } }
-- Someone who may comment names the turn of a pin that has none. An editor also
-- brings x and y up to the page as it is turned now. A pin that changed since
-- (`was`) is left alone. Returns how many rows changed.
CREATE OR REPLACE FUNCTION public.set_pin_turns(p_document_id uuid, p_pins jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_changed integer := 0;
  v_editor boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(public.user_can_access_document(p_document_id, 'commenter'), false) THEN
    RAISE EXCEPTION 'Document not found' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_pins) IS DISTINCT FROM 'object' OR pg_column_size(p_pins) > 4000000 THEN
    RAISE EXCEPTION 'The pins are needed' USING ERRCODE = '22023';
  END IF;
  v_editor := COALESCE(public.user_can_access_document(p_document_id, 'editor'), false);

  UPDATE public.mark_comments c
     SET pin_turn = p.turn,
         pin_x = CASE WHEN p.same THEN c.pin_x ELSE LEAST(100000, GREATEST(0, p.x)) END,
         pin_y = CASE WHEN p.same THEN c.pin_y ELSE LEAST(100000, GREATEST(0, p.y)) END
    FROM (
      SELECT k.key AS id,
             (k.value->>'turn')::smallint AS turn,
             (k.value->>'x')::double precision AS x,
             (k.value->>'y')::double precision AS y,
             (k.value#>>'{was,turn}')::smallint AS was_turn,
             (k.value#>>'{was,x}')::double precision AS was_x,
             (k.value#>>'{was,y}')::double precision AS was_y,
             k.value->'x' = k.value#>'{was,x}' AND k.value->'y' = k.value#>'{was,y}' AS same
        FROM jsonb_each(p_pins) AS k
    ) AS p
   WHERE c.document_id = p_document_id
     AND c.id::text = p.id
     AND c.pin_kind IS NOT NULL
     AND c.deleted_at IS NULL
     AND p.turn IS NOT NULL AND p.x IS NOT NULL AND p.y IS NOT NULL
     AND c.pin_turn IS NOT DISTINCT FROM p.was_turn
     AND p.turn IS DISTINCT FROM p.was_turn
     -- The answer an app reads has fewer digits than the row.
     AND abs(c.pin_x - p.was_x) < 0.000001 AND abs(c.pin_y - p.was_y) < 0.000001
     AND (v_editor OR (c.pin_turn IS NULL AND p.same));
  GET DIAGNOSTICS v_changed = ROW_COUNT;
  RETURN v_changed;
END;
$$;
REVOKE ALL ON FUNCTION public.set_pin_turns(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_pin_turns(uuid, jsonb) TO authenticated;
