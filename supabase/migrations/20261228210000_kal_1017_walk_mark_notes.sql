-- KAL-1017: an open walk shows the marks other people draw, change or delete,
-- without a reload, as Survey does and as its Nodes and comments already do.
--
-- walkthru.annotations joins the tables that send row notes (KAL-985, see
-- 20261223002000_kal_985_row_notes.sql). A note carries the mark's id and its
-- version, so the screen that made the change knows it already has it and does
-- not read the row again. Other screens read the row themselves, so the table's
-- own read rule still decides who sees it. No postgres_changes listener.
--
-- Marks are marked deleted, never removed, so INSERT and UPDATE cover all of it.
--
-- walkthru.walkthrough_shares sends them too, so an open walk turns view only
-- (or back) when its owner changes the person's role, and leaves the screen
-- when they take the invite away. These notes carry the invite's id alone.
--
-- To undo: drop the row_notes_walkthrough_* triggers on these two tables.

DO $$
BEGIN
  -- A database without Walkthru's tables (a local one) has no walkthru schema.
  IF to_regclass('walkthru.annotations') IS NULL THEN RETURN; END IF;

  DROP TRIGGER IF EXISTS row_notes_walkthrough_insert ON walkthru.annotations;
  CREATE TRIGGER row_notes_walkthrough_insert
    AFTER INSERT ON walkthru.annotations
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT EXECUTE FUNCTION public.send_row_notes('walkthrough', 'walkthrough_id', 'id', 'version');

  DROP TRIGGER IF EXISTS row_notes_walkthrough_update ON walkthru.annotations;
  CREATE TRIGGER row_notes_walkthrough_update
    AFTER UPDATE ON walkthru.annotations
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT EXECUTE FUNCTION public.send_row_notes('walkthrough', 'walkthrough_id', 'id', 'version');

  IF to_regclass('walkthru.walkthrough_shares') IS NULL THEN RETURN; END IF;

  DROP TRIGGER IF EXISTS row_notes_walkthrough_update ON walkthru.walkthrough_shares;
  CREATE TRIGGER row_notes_walkthrough_update
    AFTER UPDATE ON walkthru.walkthrough_shares
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT EXECUTE FUNCTION public.send_row_notes('walkthrough', 'walkthrough_id', 'id');

  DROP TRIGGER IF EXISTS row_notes_walkthrough_delete ON walkthru.walkthrough_shares;
  CREATE TRIGGER row_notes_walkthrough_delete
    AFTER DELETE ON walkthru.walkthrough_shares
    REFERENCING OLD TABLE AS old_rows
    FOR EACH STATEMENT EXECUTE FUNCTION public.send_row_notes('walkthrough', 'walkthrough_id', 'id');
END;
$$;
