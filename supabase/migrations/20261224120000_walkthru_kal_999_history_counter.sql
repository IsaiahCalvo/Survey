-- KAL-999: a Counter pin (KAL-1000, an ellipse with `counter`) is named a
-- counter in Walkthru's History, not an ellipse. One more line in the
-- function's list of mark kinds; nothing else in it changes.
DO $$
DECLARE
  was text;
  line constant text := 'WHEN s ? ''measure'' THEN ''measure''';
BEGIN
  -- A database without Walkthru's tables (a local one) has no such function.
  IF to_regprocedure('walkthru_private.record_history()') IS NULL THEN RETURN; END IF;
  was := pg_get_functiondef('walkthru_private.record_history()'::regprocedure);
  IF position('s ? ''counter''' IN was) > 0 THEN RETURN; END IF;
  IF position(line IN was) = 0 THEN RAISE EXCEPTION 'record_history() no longer lists mark kinds the way this file expects'; END IF;
  EXECUTE replace(was, line, line || E'\n            WHEN s ? ''counter'' THEN ''counter''');
END;
$$;
