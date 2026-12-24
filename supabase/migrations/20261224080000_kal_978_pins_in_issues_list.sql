-- KAL-978 (Survey issue 2622): an Issue or Task dropped on a drawing is a row
-- in its project's Issues or Tasks list.
--
-- Until now the two were separate: a pin numbered itself per document
-- (mark_comments.pin_number) and never reached project_items, so ISS-1 on the
-- drawing and ISS-1 in the list were two different things.
--
--   * A pin on a document in a project makes its list row and takes that
--     row's number. The first comment is the row's title.
--   * Status and title stay the same on both, whichever side changes them.
--   * A document that moves into a project brings its pins to that list. One
--     that leaves keeps its pins and their numbers; the old rows stay.
--   * A document outside a project is as before.
--   * Deleting a pin leaves the row: only the project owner removes rows.
--   * Guest-link and agent sessions can't write to the lists (project_items
--     policies), so a pin of theirs stays on the drawing only. It still takes
--     the project's next number, so no two pins read the same.

ALTER TABLE public.mark_comments
  ADD COLUMN IF NOT EXISTS project_item_id uuid REFERENCES public.project_items(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS mark_comments_project_item_idx
  ON public.mark_comments (project_item_id) WHERE project_item_id IS NOT NULL;

-- Numbers now come from the project, so a document can hold a pin numbered
-- there beside one it numbered itself. add_page_pin's own lock still keeps
-- two self-numbered pins apart.
DROP INDEX IF EXISTS public.mark_comments_pin_number_idx;
CREATE INDEX IF NOT EXISTS mark_comments_pin_number_idx
  ON public.mark_comments (document_id, pin_kind, pin_number) WHERE pin_number IS NOT NULL;

-- The list's title for a pin: the first line of its first comment.
CREATE OR REPLACE FUNCTION public.pin_item_title(p_body text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT left(btrim(split_part(btrim(COALESCE(p_body, '')), E'\n', 1)), 200);
$$;
REVOKE ALL ON FUNCTION public.pin_item_title(text) FROM PUBLIC;

-- Makes the list row for one pin and gives its id and number.
CREATE OR REPLACE FUNCTION public.make_pin_item(p_pin public.mark_comments, p_project_id uuid)
RETURNS public.project_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item public.project_items;
BEGIN
  INSERT INTO public.project_items (project_id, kind, title, description, status, links, created_by)
  VALUES (
    p_project_id,
    p_pin.pin_kind,
    public.pin_item_title(p_pin.body),
    CASE WHEN btrim(p_pin.body) <> public.pin_item_title(p_pin.body) THEN btrim(p_pin.body) ELSE '' END,
    replace(p_pin.pin_status, '-', '_'),
    jsonb_build_array(jsonb_build_object('document_id', p_pin.document_id)),
    p_pin.author_id
  )
  RETURNING * INTO v_item;
  RETURN v_item;
END;
$$;
REVOKE ALL ON FUNCTION public.make_pin_item(public.mark_comments, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.mark_comments_join_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_project uuid;
  v_item public.project_items;
BEGIN
  NEW.project_item_id := NULL;
  SELECT project_id INTO v_project FROM public.documents WHERE id = NEW.document_id;
  IF v_project IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.carried_from IS NOT NULL THEN
    -- A new version of the drawing: the same row, now on this file too.
    SELECT i.* INTO v_item
      FROM public.mark_comments c
      JOIN public.project_items i ON i.id = c.project_item_id
     WHERE c.id = NEW.carried_from AND i.project_id = v_project;
    IF v_item.id IS NOT NULL THEN
      NEW.project_item_id := v_item.id;
      UPDATE public.project_items
         SET links = links || jsonb_build_array(jsonb_build_object('document_id', NEW.document_id))
       WHERE id = v_item.id
         AND jsonb_array_length(links) < 50
         AND NOT links @> jsonb_build_array(jsonb_build_object('document_id', NEW.document_id));
    END IF;
    RETURN NEW;
  END IF;
  IF NOT (public.is_guest_session() OR public.is_agent_session()) THEN
    BEGIN
      v_item := public.make_pin_item(NEW, v_project);
      NEW.project_item_id := v_item.id;
      NEW.pin_number := v_item.number;
      RETURN NEW;
    EXCEPTION WHEN check_violation THEN
      -- The list is full (5,000 rows): the pin still lands on the drawing.
      NULL;
    END;
  END IF;
  INSERT INTO public.project_item_counters AS c (project_id, kind, last_number)
       VALUES (v_project, NEW.pin_kind, 1)
  ON CONFLICT (project_id, kind) DO UPDATE SET last_number = c.last_number + 1
  RETURNING last_number INTO NEW.pin_number;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_comments_join_item() FROM PUBLIC;

DROP TRIGGER IF EXISTS mark_comments_join_item ON public.mark_comments;
CREATE TRIGGER mark_comments_join_item
  BEFORE INSERT ON public.mark_comments
  FOR EACH ROW
  WHEN (NEW.pin_kind IN ('issue', 'task'))
  EXECUTE FUNCTION public.mark_comments_join_item();

-- Drawing to list. A title someone changed in the list is not written over.
CREATE OR REPLACE FUNCTION public.mark_comments_update_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.project_items i
     SET status = replace(NEW.pin_status, '-', '_'),
         title = CASE WHEN i.title = public.pin_item_title(OLD.body)
                      THEN public.pin_item_title(NEW.body) ELSE i.title END
   WHERE i.id = NEW.project_item_id
     AND (i.status <> replace(NEW.pin_status, '-', '_')
          OR (i.title = public.pin_item_title(OLD.body) AND i.title <> public.pin_item_title(NEW.body)));
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_comments_update_item() FROM PUBLIC;

DROP TRIGGER IF EXISTS mark_comments_update_item ON public.mark_comments;
CREATE TRIGGER mark_comments_update_item
  AFTER UPDATE OF pin_status, body ON public.mark_comments
  FOR EACH ROW
  WHEN (NEW.project_item_id IS NOT NULL AND NEW.deleted_at IS NULL
        AND (NEW.pin_status IS DISTINCT FROM OLD.pin_status OR NEW.body IS DISTINCT FROM OLD.body))
  EXECUTE FUNCTION public.mark_comments_update_item();

-- List to drawing. The words on the drawing follow the title only while they
-- were the same, so a longer comment is never cut down to its first line.
CREATE OR REPLACE FUNCTION public.project_items_update_pins()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.mark_comments c
     SET pin_status = replace(NEW.status, '_', '-'),
         body = CASE WHEN btrim(c.body) = OLD.title AND btrim(NEW.title) <> '' THEN NEW.title ELSE c.body END
   WHERE c.project_item_id = NEW.id
     AND c.deleted_at IS NULL
     AND (c.pin_status <> replace(NEW.status, '_', '-')
          OR (btrim(c.body) = OLD.title AND btrim(NEW.title) <> '' AND c.body <> NEW.title));
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.project_items_update_pins() FROM PUBLIC;

DROP TRIGGER IF EXISTS project_items_update_pins ON public.project_items;
CREATE TRIGGER project_items_update_pins
  AFTER UPDATE OF status, title ON public.project_items
  FOR EACH ROW
  WHEN (NEW.status IS DISTINCT FROM OLD.status OR NEW.title IS DISTINCT FROM OLD.title)
  EXECUTE FUNCTION public.project_items_update_pins();

-- A document moves to another project, into one, or out.
CREATE OR REPLACE FUNCTION public.documents_move_pin_items()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pin public.mark_comments;
  v_item public.project_items;
BEGIN
  FOR v_pin IN
    SELECT * FROM public.mark_comments
     WHERE document_id = NEW.id AND pin_kind IN ('issue', 'task') AND deleted_at IS NULL
     ORDER BY created_at
  LOOP
    v_item := NULL;
    IF NEW.project_id IS NOT NULL THEN
      BEGIN
        v_item := public.make_pin_item(v_pin, NEW.project_id);
      EXCEPTION WHEN check_violation THEN
        v_item := NULL;
      END;
    END IF;
    UPDATE public.mark_comments
       SET project_item_id = v_item.id, pin_number = COALESCE(v_item.number, pin_number)
     WHERE id = v_pin.id;
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.documents_move_pin_items() FROM PUBLIC;

DROP TRIGGER IF EXISTS documents_move_pin_items ON public.documents;
CREATE TRIGGER documents_move_pin_items
  AFTER UPDATE OF project_id ON public.documents
  FOR EACH ROW
  WHEN (NEW.project_id IS DISTINCT FROM OLD.project_id)
  EXECUTE FUNCTION public.documents_move_pin_items();

-- A row linked to a drawing that was since deleted or moved could not be
-- changed at all: every update checked the old link and was refused. An update
-- that leaves the links alone now drops the ones that no longer hold.
CREATE OR REPLACE FUNCTION public.project_items_before_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Who made it, where it lives and its ID never change.
  NEW.project_id := OLD.project_id;
  NEW.kind := OLD.kind;
  NEW.number := OLD.number;
  NEW.created_by := OLD.created_by;
  NEW.created_at := OLD.created_at;
  NEW.updated_at := now();
  -- Archive and unarchive are the project owner's, as in Drawboard (Owner
  -- and Admin only). A signed-in session without owner rights is refused;
  -- the service role (no auth.uid()) is not.
  IF NEW.archived_at IS DISTINCT FROM OLD.archived_at
     AND auth.uid() IS NOT NULL
     AND NOT public.user_can_access_project(OLD.project_id, 'owner') THEN
    RAISE EXCEPTION 'only the project owner can archive' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.links IS NOT DISTINCT FROM OLD.links THEN
    SELECT COALESCE(jsonb_agg(l.link ORDER BY l.n), '[]'::jsonb) INTO NEW.links
      FROM jsonb_array_elements(OLD.links) WITH ORDINALITY AS l(link, n)
     WHERE EXISTS (
       SELECT 1 FROM public.documents d
        WHERE d.id::text = l.link ->> 'document_id' AND d.project_id = OLD.project_id);
  END IF;
  PERFORM public.project_items_check(NEW);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.project_items_before_update() FROM PUBLIC;

-- The Issues and Tasks already on drawings in a project join its lists.
DO $$
DECLARE
  v_pin public.mark_comments;
  v_project uuid;
  v_item public.project_items;
BEGIN
  FOR v_pin IN
    SELECT c.* FROM public.mark_comments c
      JOIN public.documents d ON d.id = c.document_id
     WHERE c.pin_kind IN ('issue', 'task') AND c.deleted_at IS NULL
       AND c.project_item_id IS NULL AND d.project_id IS NOT NULL
       AND d.superseded_by IS NULL
     ORDER BY c.created_at
  LOOP
    SELECT project_id INTO v_project FROM public.documents WHERE id = v_pin.document_id;
    v_item := public.make_pin_item(v_pin, v_project);
    UPDATE public.mark_comments SET project_item_id = v_item.id, pin_number = v_item.number WHERE id = v_pin.id;
  END LOOP;
END;
$$;
