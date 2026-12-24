-- KAL-1005: a Node dropped while a walk is recording remembers how far into
-- the recording it was dropped, so the Node can play from that moment. The
-- device keeps the time with pauses left out, as the sound file does; a start
-- time and a paused total can't say where the pauses were.
--
-- created_during_recording_id already says which recording. Adds only: old
-- rows stay empty, and an app that doesn't know the column is unchanged.

DO $$
BEGIN
  -- A database without Walkthru's tables (a local one) has no walkthru schema.
  IF to_regclass('walkthru.nodes') IS NULL THEN RETURN; END IF;

  SET LOCAL lock_timeout = '5s';
  ALTER TABLE walkthru.nodes ADD COLUMN IF NOT EXISTS recording_offset_ms integer
    CONSTRAINT nodes_recording_offset_ms_check CHECK (recording_offset_ms IS NULL OR recording_offset_ms >= 0);

  COMMENT ON COLUMN walkthru.nodes.recording_offset_ms IS
    'How far into created_during_recording_id the Node was dropped, in ms, pauses left out.';
END;
$$;

NOTIFY pgrst, 'reload schema';
