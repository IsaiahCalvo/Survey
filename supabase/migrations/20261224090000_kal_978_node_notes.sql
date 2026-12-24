-- KAL-978 (Walkthru #827): an open walk shows the Nodes other people place,
-- move, rename or delete, without a reload.
--
-- walkthru.nodes joins the tables that send row notes (KAL-985, see
-- 20261223002000_kal_985_row_notes.sql): a short private note says which Nodes
-- changed, and the screen reads those rows itself, so the table's own read rule
-- still decides who sees them. No postgres_changes listener.
--
-- Nodes are marked deleted, never removed, so INSERT and UPDATE cover all of it.
--
-- To undo: drop the two row_notes_walkthrough_* triggers on walkthru.nodes.

DO $$
BEGIN
  -- A database without Walkthru's tables (a local one) has no walkthru schema.
  IF to_regclass('walkthru.nodes') IS NULL THEN RETURN; END IF;

  DROP TRIGGER IF EXISTS row_notes_walkthrough_insert ON walkthru.nodes;
  CREATE TRIGGER row_notes_walkthrough_insert
    AFTER INSERT ON walkthru.nodes
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT EXECUTE FUNCTION public.send_row_notes('walkthrough', 'walkthrough_id', 'id');

  DROP TRIGGER IF EXISTS row_notes_walkthrough_update ON walkthru.nodes;
  CREATE TRIGGER row_notes_walkthrough_update
    AFTER UPDATE ON walkthru.nodes
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT EXECUTE FUNCTION public.send_row_notes('walkthrough', 'walkthrough_id', 'id');
END;
$$;
