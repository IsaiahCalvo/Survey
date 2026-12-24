-- KAL-999: Walkthru's History shows what people really did to a walk.
--
-- walkthru.drawing_history_events has been there since October, but nothing
-- has written to it since 11 November: only one old web build called its
-- commit function. Triggers write it now, so a change made on the web, on a
-- phone, or offline and sent later is in it, whichever call saved it.
--
-- What gets a line: drawn marks (annotations), marks of the PDF itself
-- (imported_pdf_annotation_edits), Nodes, Notes, and photos, videos and audio.
-- One line per person, page and action in one transaction. The same small
-- edit of one mark within two minutes moves its line on instead of adding
-- another (typing a Note saves every few seconds).
--
-- A trouble here never stops the save it stands behind.
--
-- Only adds: two columns, one more allowed writer, one function, triggers.
-- To undo: drop the history_* triggers.

DO $$
BEGIN
  -- A database without Walkthru's tables (a local one) has no walkthru schema.
  IF to_regclass('walkthru.drawing_history_events') IS NULL THEN RETURN; END IF;

  -- What an 'edit' was: move, resize, rotate, recolor, erase, text edit, lock, unlock.
  ALTER TABLE walkthru.drawing_history_events ADD COLUMN IF NOT EXISTS detail text;
  -- The name of what it was about: a Node's title, or the Node a photo is on.
  ALTER TABLE walkthru.drawing_history_events ADD COLUMN IF NOT EXISTS label text;
  ALTER TABLE walkthru.drawing_history_events DROP CONSTRAINT IF EXISTS drawing_history_events_writer_check;
  ALTER TABLE walkthru.drawing_history_events ADD CONSTRAINT drawing_history_events_writer_check
    CHECK (writer IN ('native', 'imported', 'selected', 'page', 'copy', 'row'));

  -- How wide and how tall a mark is, to tell a move from a resize.
  CREATE OR REPLACE FUNCTION walkthru_private.history_stroke_size(p_stroke jsonb)
  RETURNS numeric[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $fn$
    SELECT ARRAY[
      max((p->>'xPct')::numeric) - min((p->>'xPct')::numeric),
      max((p->>'yPct')::numeric) - min((p->>'yPct')::numeric)]
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_stroke->'points') = 'array' THEN p_stroke->'points' ELSE '[]' END) p
  $fn$;

  -- What an edit of a drawn mark was; null when nothing a person would see changed.
  CREATE OR REPLACE FUNCTION walkthru_private.history_stroke_edit(p_old jsonb, p_new jsonb)
  RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $fn$
  DECLARE
    -- Kept by the app itself: where a mark is in the pile, its group, its layer.
    quiet text[] := ARRAY['stackOrder', 'groupId', 'layerId'];
    placed text[] := ARRAY['points', 'geometry', 'rotationDeg'];
    was numeric[]; now_is numeric[];
  BEGIN
    IF p_old - quiet = p_new - quiet THEN RETURN NULL; END IF;
    IF p_old->'locked' IS DISTINCT FROM p_new->'locked' THEN
      RETURN CASE WHEN coalesce((p_new->>'locked')::boolean, false) THEN 'lock' ELSE 'unlock' END;
    END IF;
    IF p_old->'text'->>'value' IS DISTINCT FROM p_new->'text'->>'value' THEN RETURN 'text edit'; END IF;
    IF p_old->'color' IS DISTINCT FROM p_new->'color' THEN RETURN 'recolor'; END IF;
    -- Its look or its words changed, not its place.
    IF (p_old->'points', p_old->'geometry', p_old->'rotationDeg')
       IS NOT DISTINCT FROM (p_new->'points', p_new->'geometry', p_new->'rotationDeg') THEN RETURN 'edit'; END IF;
    IF p_old->'rotationDeg' IS DISTINCT FROM p_new->'rotationDeg' THEN RETURN 'rotate'; END IF;
    -- The eraser leaves a mark in pieces: more or fewer points than before.
    IF p_new ? 'geometry' AND length((p_old->'geometry')::text) IS DISTINCT FROM length((p_new->'geometry')::text)
       AND (NOT p_old ? 'geometry' OR jsonb_array_length(p_old->'points') <> jsonb_array_length(p_new->'points')) THEN
      RETURN 'erase';
    END IF;
    was := walkthru_private.history_stroke_size(p_old);
    now_is := walkthru_private.history_stroke_size(p_new);
    IF abs(coalesce(was[1], 0) - coalesce(now_is[1], 0)) < 0.0005
       AND abs(coalesce(was[2], 0) - coalesce(now_is[2], 0)) < 0.0005 THEN RETURN 'move'; END IF;
    RETURN 'resize';
  END $fn$;

  CREATE OR REPLACE FUNCTION walkthru_private.record_history()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
  DECLARE
    actor uuid := auth.uid();
    who text;
    changed record; o jsonb; n jsonb; s jsonb;
    act text; how text; kind text; mark text; name text;
    floor uuid; page integer; wt uuid; node uuid; gone boolean;
    last_line record;
  BEGIN
    -- The server's own housekeeping is nobody's change.
    IF actor IS NULL THEN RETURN NULL; END IF;
    who := left(coalesce(
      nullif(btrim(auth.jwt()->'user_metadata'->>'display_name'), ''),
      nullif(btrim(auth.jwt()->'user_metadata'->>'full_name'), ''),
      nullif(btrim(auth.jwt()->'user_metadata'->>'name'), ''),
      nullif(split_part(coalesce(auth.jwt()->>'email', ''), '@', 1), '')), 120);

    FOR changed IN EXECUTE CASE WHEN TG_OP = 'INSERT'
      THEN 'SELECT NULL::jsonb AS o, to_jsonb(r) AS n FROM new_rows r'
      ELSE 'SELECT to_jsonb(p) AS o, to_jsonb(r) AS n FROM new_rows r JOIN old_rows p ON p.id = r.id' END
    LOOP
      o := changed.o; n := changed.n;
      wt := (n->>'walkthrough_id')::uuid;
      floor := (n->>'floor_id')::uuid;
      page := (n->>'page_index')::integer;
      mark := n->>'id'; how := NULL; name := NULL; node := NULL;

      IF TG_TABLE_NAME = 'imported_pdf_annotation_edits' THEN
        mark := (n->>'asset_id') || ':' || (n->>'page_index') || ':' || (n->>'source_annotation_id');
        kind := 'mark';
        act := CASE
          WHEN (n->>'hidden')::boolean AND NOT coalesce((o->>'hidden')::boolean, false) THEN 'delete'
          WHEN coalesce((o->>'hidden')::boolean, false) AND NOT (n->>'hidden')::boolean THEN 'restore'
          WHEN o IS NULL AND n->>'copy_source_id' IS NOT NULL THEN 'create'
          ELSE 'edit' END;
        IF act = 'edit' AND o IS NOT NULL THEN
          how := CASE
            WHEN o->'rotation_deg' <> n->'rotation_deg' THEN 'rotate'
            WHEN o->'width_pct' <> n->'width_pct' OR o->'height_pct' <> n->'height_pct' THEN 'resize'
            WHEN o->'left_pct' <> n->'left_pct' OR o->'top_pct' <> n->'top_pct' THEN 'move'
            WHEN o->'style' <> n->'style' THEN 'edit' END;
          IF how IS NULL THEN CONTINUE; END IF;
        END IF;
      ELSE
        act := CASE
          WHEN o IS NULL THEN 'create'
          WHEN o->>'deleted_at' IS NULL AND n->>'deleted_at' IS NOT NULL THEN 'delete'
          WHEN o->>'deleted_at' IS NOT NULL AND n->>'deleted_at' IS NULL THEN 'restore'
          ELSE 'edit' END;
        -- Saved already deleted (made and thrown away offline), or touched since.
        IF n->>'deleted_at' IS NOT NULL AND act <> 'delete' THEN CONTINUE; END IF;

        IF TG_TABLE_NAME = 'annotations' THEN
          s := n->'stroke';
          kind := CASE
            WHEN s ? 'pageScale' THEN 'pageScale'
            WHEN s ? 'measure' THEN 'measure'
            WHEN s ? 'textMarkup' THEN coalesce(s->'textMarkup'->>'kind', 'highlight')
            WHEN s->'text'->>'kind' IN ('callout', 'stamp') THEN s->'text'->>'kind'
            WHEN s ? 'text' THEN 'text'
            WHEN s ? 'image' THEN 'image'
            WHEN s->'shape'->>'kind' = 'line'
              AND (coalesce(s->'shape'->>'arrowheadStyle', 'none') <> 'none' OR coalesce(s->'shape'->>'startArrowheadStyle', 'none') <> 'none') THEN 'arrow'
            WHEN s ? 'shape' AND s->>'lineStyle' = 'cloud' THEN 'cloud'
            ELSE coalesce(s->'shape'->>'kind', n->>'kind', 'mark') END;
          IF act = 'edit' THEN
            how := walkthru_private.history_stroke_edit(o->'stroke', s);
            IF how IS NULL THEN CONTINUE; END IF;
          END IF;
        ELSIF TG_TABLE_NAME = 'nodes' THEN
          kind := 'node';
          name := n->>'title';
          IF act = 'edit' THEN
            how := CASE
              WHEN (o->'x_pct', o->'y_pct', o->'page_index', o->'floor_id') IS DISTINCT FROM (n->'x_pct', n->'y_pct', n->'page_index', n->'floor_id') THEN 'move'
              WHEN (o->'title', o->'node_type_id', o->'location') IS DISTINCT FROM (n->'title', n->'node_type_id', n->'location') THEN 'edit' END;
            IF how IS NULL THEN CONTINUE; END IF;
          END IF;
        ELSIF TG_TABLE_NAME = 'notes' THEN
          kind := 'note';
          node := (n->>'node_id')::uuid;
          -- An empty Note is only the open box.
          IF act = 'create' AND coalesce(btrim(n->>'text'), '') = '' AND n->>'drawing_path' IS NULL THEN CONTINUE; END IF;
          IF act = 'edit' THEN
            IF (o->'text', o->'drawing_path') IS NOT DISTINCT FROM (n->'text', n->'drawing_path') THEN CONTINUE; END IF;
            how := 'text edit';
          END IF;
        ELSE
          -- Photos, videos and audio: only added, deleted and brought back.
          IF act = 'edit' THEN CONTINUE; END IF;
          kind := n->>'kind';
          node := (n->>'node_id')::uuid;
        END IF;
      END IF;

      IF node IS NOT NULL THEN
        SELECT x.title, x.floor_id, x.page_index, x.deleted_at IS NOT NULL INTO name, floor, page, gone
          FROM walkthru.nodes x WHERE x.id = node;
        -- Notes and files go and come back with their Node: the Node's line says it.
        IF act = 'delete' AND gone THEN CONTINUE; END IF;
        IF act = 'restore' AND EXISTS (
          SELECT 1 FROM walkthru.drawing_history_events e
          WHERE e.walkthrough_id = wt AND e.actor_id = actor AND e.action_type = 'restore'
            AND e.mark_ids @> jsonb_build_array(node) AND e.occurred_at > clock_timestamp() - interval '30 seconds'
        ) THEN CONTINUE; END IF;
      END IF;

      IF act = 'edit' THEN
        SELECT e.id, e.mark_ids, e.detail, e.actor_id, e.occurred_at INTO last_line
          FROM walkthru.drawing_history_events e WHERE e.walkthrough_id = wt
          ORDER BY e.occurred_at DESC, e.id DESC LIMIT 1;
        IF FOUND AND last_line.actor_id = actor AND last_line.detail IS NOT DISTINCT FROM how
           AND last_line.mark_ids = jsonb_build_array(mark)
           AND last_line.occurred_at > clock_timestamp() - interval '2 minutes' THEN
          UPDATE walkthru.drawing_history_events e
            SET occurred_at = clock_timestamp(), label = left(name, 200), floor_id = floor, page_index = page
            WHERE e.id = last_line.id;
          CONTINUE;
        END IF;
      END IF;

      INSERT INTO walkthru.drawing_history_events AS e
        (walkthrough_id, actor_id, actor_name, command_key, writer, direction, floor_id, page_index,
         scopes, action_type, annotation_type, item_count, mark_ids, detail, label)
      VALUES (wt, actor, who,
        concat_ws(':', 'row', pg_catalog.pg_current_xact_id()::text, TG_TABLE_NAME, floor::text, page::text, act, how),
        'row', 'commit', floor, page,
        CASE WHEN node IS NULL THEN '[]' ELSE jsonb_build_array(jsonb_build_object('nodeId', node)) END, act, kind, 1, jsonb_build_array(mark), how, left(name, 200))
      ON CONFLICT (walkthrough_id, command_key) DO UPDATE SET
        item_count = e.item_count + 1,
        annotation_type = CASE WHEN e.annotation_type = excluded.annotation_type THEN e.annotation_type ELSE 'mark' END,
        label = CASE WHEN e.label = excluded.label THEN e.label END,
        mark_ids = CASE WHEN jsonb_array_length(e.mark_ids) < 500 THEN e.mark_ids || excluded.mark_ids ELSE e.mark_ids END
      WHERE NOT e.mark_ids @> excluded.mark_ids;
    END LOOP;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'walkthru history: % (%)', SQLERRM, SQLSTATE;
    RETURN NULL;
  END $fn$;

  REVOKE ALL ON FUNCTION walkthru_private.history_stroke_size(jsonb) FROM PUBLIC, anon, authenticated;
  REVOKE ALL ON FUNCTION walkthru_private.history_stroke_edit(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
  REVOKE ALL ON FUNCTION walkthru_private.record_history() FROM PUBLIC, anon, authenticated;

  DROP TRIGGER IF EXISTS history_insert ON walkthru.annotations;
  CREATE TRIGGER history_insert AFTER INSERT ON walkthru.annotations
    REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION walkthru_private.record_history();
  DROP TRIGGER IF EXISTS history_update ON walkthru.annotations;
  CREATE TRIGGER history_update AFTER UPDATE ON walkthru.annotations
    REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION walkthru_private.record_history();

  DROP TRIGGER IF EXISTS history_insert ON walkthru.nodes;
  CREATE TRIGGER history_insert AFTER INSERT ON walkthru.nodes
    REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION walkthru_private.record_history();
  DROP TRIGGER IF EXISTS history_update ON walkthru.nodes;
  CREATE TRIGGER history_update AFTER UPDATE ON walkthru.nodes
    REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION walkthru_private.record_history();

  DROP TRIGGER IF EXISTS history_insert ON walkthru.notes;
  CREATE TRIGGER history_insert AFTER INSERT ON walkthru.notes
    REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION walkthru_private.record_history();
  DROP TRIGGER IF EXISTS history_update ON walkthru.notes;
  CREATE TRIGGER history_update AFTER UPDATE ON walkthru.notes
    REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION walkthru_private.record_history();

  DROP TRIGGER IF EXISTS history_insert ON walkthru.media_assets;
  CREATE TRIGGER history_insert AFTER INSERT ON walkthru.media_assets
    REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION walkthru_private.record_history();
  DROP TRIGGER IF EXISTS history_update ON walkthru.media_assets;
  CREATE TRIGGER history_update AFTER UPDATE ON walkthru.media_assets
    REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION walkthru_private.record_history();

  DROP TRIGGER IF EXISTS history_insert ON walkthru.imported_pdf_annotation_edits;
  CREATE TRIGGER history_insert AFTER INSERT ON walkthru.imported_pdf_annotation_edits
    REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION walkthru_private.record_history();
  DROP TRIGGER IF EXISTS history_update ON walkthru.imported_pdf_annotation_edits;
  CREATE TRIGGER history_update AFTER UPDATE ON walkthru.imported_pdf_annotation_edits
    REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION walkthru_private.record_history();
END;
$$;

NOTIFY pgrst, 'reload schema';
