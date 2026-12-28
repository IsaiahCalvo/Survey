-- KAL-1017: every Walkthru Category that has no library entry gets one.
--
-- Walkthru ties a Category to the shared library (public.library_entries) when
-- it is made, so a hand-off matches it by id. Until 2026-12-28 the entry was
-- refused without a word (the app sent no id, and the table makes none), so
-- most Categories have no link. This makes what is missing, by the app's own
-- rule: the owner's "My library" entry with the exact same name, or a new one.
--
-- It only adds. No Category or entry is renamed, moved or removed, and a
-- Category that already has a link keeps it. An entry its owner took out of
-- the library stays out: a new one is made beside it, as the app does.
--
-- To undo: nothing needs it; the links can be set to null again.

DO $$
BEGIN
  -- A database without Walkthru's tables (a local one) has no walkthru schema.
  IF to_regclass('walkthru.node_types') IS NULL
     OR to_regclass('public.library_entries') IS NULL THEN RETURN; END IF;

  INSERT INTO public.library_entries (id, kind, scope, name, created_by)
  SELECT gen_random_uuid(), 'category', 'mine', missing.name, missing.owner_id
  FROM (
    SELECT DISTINCT t.owner_id, btrim(t.name) AS name
    FROM walkthru.node_types t
    JOIN auth.users u ON u.id = t.owner_id
    WHERE t.library_entry_id IS NULL
      AND t.deleted_at IS NULL
      AND char_length(btrim(t.name)) BETWEEN 1 AND 120
  ) missing
  WHERE NOT EXISTS (
    SELECT 1 FROM public.library_entries e
    WHERE e.kind = 'category' AND e.scope = 'mine' AND e.removed_at IS NULL
      AND e.created_by = missing.owner_id AND e.name = missing.name
  );

  -- This trigger asks who the signed-in person is. Nobody is, in a migration.
  -- One transaction: nobody else ever sees the table without it.
  ALTER TABLE walkthru.node_types DISABLE TRIGGER enforce_row_owner_can_write_walkthrough;

  UPDATE walkthru.node_types t
  SET library_entry_id = (
    SELECT e.id FROM public.library_entries e
    WHERE e.kind = 'category' AND e.scope = 'mine' AND e.removed_at IS NULL
      AND e.created_by = t.owner_id AND e.name = btrim(t.name)
    ORDER BY e.created_at, e.id
    LIMIT 1
  )
  WHERE t.library_entry_id IS NULL
    AND t.deleted_at IS NULL
    AND char_length(btrim(t.name)) BETWEEN 1 AND 120;

  ALTER TABLE walkthru.node_types ENABLE TRIGGER enforce_row_owner_can_write_walkthrough;
END;
$$;
