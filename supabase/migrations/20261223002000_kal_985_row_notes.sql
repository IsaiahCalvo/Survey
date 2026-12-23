-- KAL-985 (2026-12-22): a table tells the open screens that a row changed, so
-- the database no longer has to be asked twice a second.
--
-- Screens used to listen through Realtime's `postgres_changes`. While even one
-- person listens that way, Realtime asks the database for changes twice a
-- second (realtime.list_changes, about 2,000 pages each time) over six
-- connections and a replication slot of its own. On a machine as small as the
-- free plan's that took 63% of all disk calls.
--
-- Now each table posts a short note on a PRIVATE Realtime Broadcast topic, the
-- way a rename already does (20261028061500_document_rename_broadcast.sql):
--
--   rows:document:<id>     annotation_updates, mark_comments,
--                          document_collaborators, document_presence,
--                          documents (lock and Archive only)
--   rows:project:<id>      project_items, project_item_comments,
--                          project_photos, project_photo_links,
--                          mark_library_items (the project's library)
--   rows:user:<id>         mark_library_items (your own)
--   rows:walkthrough:<id>  walkthru.annotation_comments
--
-- A note is { table, op, rows } and its rows carry keys, not content. The
-- screen then reads the row itself, so the table's own SELECT policy still
-- decides who sees what, also for someone who was removed after they joined.
-- Two tables send whole rows because nobody writes content there: who is
-- viewing (document_presence) and which photo belongs to which item
-- (project_photo_links). src/services/rowNotes.js is the other side.
--
-- One statement sends one note per topic, however many rows it wrote (in parts
-- of 200). A failed send never fails the save.
--
-- The tables stay in the supabase_realtime publication: apps installed before
-- this still listen the old way.
--
-- To undo: drop the row_notes_* triggers, the two functions and the policies
-- rows_receive and walkthru_rows_receive.

CREATE OR REPLACE FUNCTION public.send_row_notes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
-- Arguments: the topic's kind, the column that holds its id, then the columns
-- a note carries.
DECLARE
  source text := CASE TG_OP WHEN 'DELETE' THEN 'old_rows' ELSE 'new_rows' END;
  fields text := '';
  part record;
BEGIN
  FOR i IN 2 .. TG_NARGS - 1 LOOP
    fields := fields || format('%s%L, %I', CASE WHEN i > 2 THEN ', ' ELSE '' END, TG_ARGV[i], TG_ARGV[i]);
  END LOOP;
  FOR part IN EXECUTE format(
    'SELECT topic_id, jsonb_agg(note) AS notes
       FROM (SELECT %1$I::text AS topic_id, jsonb_build_object(%2$s) AS note,
                    (row_number() OVER (PARTITION BY %1$I) - 1) / 200 AS part
               FROM %3$I WHERE %1$I IS NOT NULL) n
      GROUP BY topic_id, part ORDER BY topic_id, part',
    TG_ARGV[1], fields, source)
  LOOP
    PERFORM realtime.send(
      jsonb_build_object('table', TG_TABLE_NAME, 'op', TG_OP, 'rows', part.notes),
      'rows', 'rows:' || TG_ARGV[0] || ':' || part.topic_id, true);
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- The save is what matters; other screens catch up on their next read.
  RAISE WARNING 'send_row_notes failed on %: %', TG_TABLE_NAME, SQLERRM;
  RETURN NULL;
END;
$$;

-- documents is written all the time (thumbnails, marker bumps, last opened), so
-- it sends only for the columns an open document shows live.
CREATE OR REPLACE FUNCTION public.send_document_state_note()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM realtime.send(
    jsonb_build_object('table', 'documents', 'op', 'UPDATE', 'rows', jsonb_build_array(jsonb_build_object('id', NEW.id))),
    'rows', 'rows:document:' || NEW.id::text, true);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'send_document_state_note failed: %', SQLERRM;
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.send_row_notes() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.send_document_state_note() FROM PUBLIC, anon, authenticated;

-- A trigger that sees all rows of a statement covers one kind of write, so
-- each table gets one per kind.
DO $$
DECLARE
  spec record;
  op text;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('public.annotation_updates',     'document', 'document_id', 'INSERT',               'seq, client_id, client_seq'),
      ('public.mark_comments',          'document', 'document_id', 'INSERT,UPDATE,DELETE', 'id'),
      ('public.document_collaborators', 'document', 'document_id', 'INSERT,UPDATE,DELETE', 'document_id'),
      ('public.document_presence',      'document', 'document_id', 'INSERT,UPDATE,DELETE',
        'id, document_id, user_id, client_type, display_name, current_page, cursor_position, selected_annotation_id, last_seen'),
      ('public.project_items',          'project',  'project_id',  'INSERT,UPDATE,DELETE', 'id'),
      ('public.project_item_comments',  'project',  'project_id',  'INSERT,DELETE',        'id'),
      ('public.project_photos',         'project',  'project_id',  'INSERT,UPDATE,DELETE', 'id'),
      ('public.project_photo_links',    'project',  'project_id',  'INSERT,DELETE',        'photo_id, item_id, project_id'),
      ('public.mark_library_items',     'project',  'project_id',  'INSERT,UPDATE,DELETE', 'id'),
      ('public.mark_library_items',     'user',     'created_by',  'INSERT,UPDATE,DELETE', 'id'),
      ('walkthru.annotation_comments',  'walkthrough', 'walkthrough_id', 'INSERT,UPDATE,DELETE', 'id')
    ) AS t(table_name, kind, id_column, ops, columns)
  LOOP
    -- A database without Walkthru's tables (a local one) has no walkthru schema.
    CONTINUE WHEN to_regclass(spec.table_name) IS NULL;
    FOREACH op IN ARRAY string_to_array(spec.ops, ',') LOOP
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON %s', 'row_notes_' || spec.kind || '_' || lower(op), spec.table_name);
      EXECUTE format(
        'CREATE TRIGGER %I AFTER %s ON %s REFERENCING %s FOR EACH STATEMENT EXECUTE FUNCTION public.send_row_notes(%s)',
        'row_notes_' || spec.kind || '_' || lower(op), op, spec.table_name,
        CASE op WHEN 'DELETE' THEN 'OLD TABLE AS old_rows' ELSE 'NEW TABLE AS new_rows' END,
        (SELECT string_agg(quote_literal(trim(arg)), ', ' ORDER BY n)
           FROM unnest(ARRAY[spec.kind, spec.id_column] || string_to_array(spec.columns, ',')) WITH ORDINALITY AS a(arg, n)));
    END LOOP;
  END LOOP;
END;
$$;

DROP TRIGGER IF EXISTS row_notes_document_state ON public.documents;
CREATE TRIGGER row_notes_document_state
  AFTER UPDATE ON public.documents
  FOR EACH ROW
  WHEN (OLD.locked_at IS DISTINCT FROM NEW.locked_at
     OR OLD.locked_by IS DISTINCT FROM NEW.locked_by
     OR OLD.locked_label IS DISTINCT FROM NEW.locked_label
     OR OLD.user_archived_at IS DISTINCT FROM NEW.user_archived_at)
  EXECUTE FUNCTION public.send_document_state_note();

-- Receive only. Nobody sends on these topics from the app, so a note can only
-- come from the database.
DROP POLICY IF EXISTS rows_receive ON realtime.messages;
CREATE POLICY rows_receive ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    realtime.messages.extension = 'broadcast'
    AND CASE
      WHEN realtime.topic() ~ '^rows:document:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.user_can_access_document(substring(realtime.topic() FROM 15)::uuid, 'viewer')
      WHEN realtime.topic() ~ '^rows:project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.user_can_access_project(substring(realtime.topic() FROM 14)::uuid, 'viewer')
      ELSE realtime.topic() = 'rows:user:' || (SELECT auth.uid())::text
    END
  );

DO $$
BEGIN
  IF to_regprocedure('walkthru_private.current_user_can_read_walkthrough(uuid)') IS NULL THEN RETURN; END IF;
  DROP POLICY IF EXISTS walkthru_rows_receive ON realtime.messages;
  CREATE POLICY walkthru_rows_receive ON realtime.messages
    FOR SELECT TO authenticated
    USING (
      realtime.messages.extension = 'broadcast'
      AND CASE
        WHEN realtime.topic() ~ '^rows:walkthrough:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          THEN walkthru_private.current_user_can_read_walkthrough(substring(realtime.topic() FROM 18)::uuid)
        ELSE FALSE
      END
    );
END;
$$;
