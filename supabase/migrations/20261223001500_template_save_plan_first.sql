-- replace_my_templates: on the Free plan, say "needs the Pro plan" again
-- (KAL-971). The version check of 20261222223000 ran before the plan check.
-- On Free the update policy matches no row, so the save was answered with
-- "Template changed since it was read": the app tried five times and then said
-- only "Could not save templates". The two checks swap places. Nothing else
-- changes, and no data changes.
CREATE OR REPLACE FUNCTION public.replace_my_templates(p_templates jsonb)
RETURNS SETOF public.templates
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  caller_id uuid := auth.uid();
  entry jsonb;
  requested_id uuid;
  expected_at timestamptz;
  persisted_id uuid;
  retained_ids uuid[] := ARRAY[]::uuid[];
  plan_ok boolean;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_templates IS NULL OR jsonb_typeof(p_templates) <> 'array' THEN
    RAISE EXCEPTION 'Templates must be a JSON array';
  END IF;

  plan_ok := public.has_feature_access(caller_id, 'templates');

  -- Two calls for the same owner must not interleave their upserts into a
  -- mixed snapshot.
  PERFORM pg_advisory_xact_lock(hashtext(caller_id::text)::bigint);

  FOR entry IN SELECT value FROM jsonb_array_elements(p_templates)
  LOOP
    persisted_id := NULL;
    IF jsonb_typeof(entry) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Template entries must be JSON objects';
    END IF;
    IF jsonb_typeof(entry->'name') IS DISTINCT FROM 'string' OR btrim(entry->>'name') = '' THEN
      RAISE EXCEPTION 'Template entries require a non-empty name';
    END IF;
    IF jsonb_typeof(entry->'config') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Template config must be a JSON object';
    END IF;
    BEGIN
      requested_id := (entry->>'supabase_id')::uuid;
    EXCEPTION WHEN invalid_text_representation OR null_value_not_allowed THEN
      RAISE EXCEPTION 'Invalid template row id';
    END;
    IF requested_id IS NULL THEN
      RAISE EXCEPTION 'Invalid template row id';
    END IF;
    IF requested_id = ANY(retained_ids) THEN
      RAISE EXCEPTION 'Duplicate template row id';
    END IF;

    expected_at := (entry->>'expected_updated_at')::timestamptz;

    UPDATE public.templates
    SET name = btrim(entry->>'name'),
        config = entry->'config',
        updated_at = NOW()
    WHERE id = requested_id AND user_id = caller_id
      AND (expected_at IS NULL OR updated_at = expected_at)
    RETURNING id INTO persisted_id;

    IF persisted_id IS NULL THEN
      -- Plan first: on Free the update policy hides the row, so it was not
      -- changed by anyone, and the save must say why it was turned down.
      IF NOT plan_ok THEN
        RAISE EXCEPTION 'Saving templates needs the Pro plan.' USING HINT = 'plan';
      END IF;
      IF expected_at IS NOT NULL
        AND EXISTS (SELECT 1 FROM public.templates WHERE id = requested_id AND user_id = caller_id) THEN
        RAISE EXCEPTION 'Template changed since it was read' USING ERRCODE = 'PT409';
      END IF;
      IF EXISTS (SELECT 1 FROM public.templates WHERE id = requested_id) THEN
        RAISE EXCEPTION 'Template row does not belong to the signed-in user';
      END IF;

      INSERT INTO public.templates (id, user_id, name, config)
      VALUES (
        requested_id,
        caller_id,
        btrim(entry->>'name'),
        entry->'config'
      )
      RETURNING id INTO persisted_id;
    END IF;
    retained_ids := array_append(retained_ids, persisted_id);
  END LOOP;

  RETURN QUERY
    SELECT template.*
    FROM public.templates AS template
    WHERE template.user_id = caller_id
      AND template.user_archived_at IS NULL
    ORDER BY template.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_my_templates(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.replace_my_templates(jsonb) TO authenticated;
