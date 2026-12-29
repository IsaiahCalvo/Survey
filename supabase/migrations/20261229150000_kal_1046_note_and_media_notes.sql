-- KAL-1046: an open walk shows the notes, photos, videos and audio other people
-- add, change or remove, without a reload.
--
-- walkthru.notes and walkthru.media_assets join walkthru.nodes (KAL-978, see
-- 20261224090000_kal_978_node_notes.sql) as tables that send row notes: a short
-- private note says which rows changed, and the screen reads those rows itself,
-- so each table's own read rule still decides who sees them. No
-- postgres_changes listener.
--
-- Both tables mark rows deleted and never remove them, so INSERT and UPDATE
-- cover all of it.
--
-- To undo: drop the two row_notes_walkthrough_* triggers on each table.

DO $$
DECLARE
  live_table text;
BEGIN
  FOREACH live_table IN ARRAY ARRAY['walkthru.notes', 'walkthru.media_assets'] LOOP
    -- A database without Walkthru's tables (a local one) has no walkthru schema.
    CONTINUE WHEN to_regclass(live_table) IS NULL;

    EXECUTE format('DROP TRIGGER IF EXISTS row_notes_walkthrough_insert ON %s', live_table);
    EXECUTE format(
      'CREATE TRIGGER row_notes_walkthrough_insert AFTER INSERT ON %s '
      'REFERENCING NEW TABLE AS new_rows '
      'FOR EACH STATEMENT EXECUTE FUNCTION public.send_row_notes(''walkthrough'', ''walkthrough_id'', ''id'')',
      live_table);

    EXECUTE format('DROP TRIGGER IF EXISTS row_notes_walkthrough_update ON %s', live_table);
    EXECUTE format(
      'CREATE TRIGGER row_notes_walkthrough_update AFTER UPDATE ON %s '
      'REFERENCING NEW TABLE AS new_rows '
      'FOR EACH STATEMENT EXECUTE FUNCTION public.send_row_notes(''walkthrough'', ''walkthrough_id'', ''id'')',
      live_table);
  END LOOP;
END;
$$;
