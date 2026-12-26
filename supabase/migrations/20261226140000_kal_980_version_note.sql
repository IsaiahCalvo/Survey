-- KAL-980 (2026-12-26): an open document hears of a new version, instead of
-- asking for its versions every 20 seconds.
--
-- `documents` already sends a note on rows:document:<id> when its lock or its
-- Archive state changes (20261223002000_kal_985_row_notes.sql). A new version,
-- a deleted version and its Undo all write superseded_by, so they send one now
-- too. The note still carries only the id; the screen reads the versions
-- itself. src/components/DocumentVersionsButton.jsx listens.
--
-- To undo: create the trigger again without the superseded_by line.

DROP TRIGGER IF EXISTS row_notes_document_state ON public.documents;
CREATE TRIGGER row_notes_document_state
  AFTER UPDATE ON public.documents
  FOR EACH ROW
  WHEN (OLD.locked_at IS DISTINCT FROM NEW.locked_at
     OR OLD.locked_by IS DISTINCT FROM NEW.locked_by
     OR OLD.locked_label IS DISTINCT FROM NEW.locked_label
     OR OLD.user_archived_at IS DISTINCT FROM NEW.user_archived_at
     OR OLD.superseded_by IS DISTINCT FROM NEW.superseded_by)
  EXECUTE FUNCTION public.send_document_state_note();
