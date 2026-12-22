-- replace_my_templates: a save never deletes a template (KAL-971).
-- It deleted every template of the caller that was not in the list it was
-- sent. The editor's list holds no archived ones, so archiving a template and
-- then saving any other one erased it for good, with its sharing and its links
-- to drawings, instead of keeping it in Archive for 30 days. A template made
-- on another device since this list loaded went the same way.
-- Delete in the app is archive_template (KAL-432) and Archive's own Delete
-- (purge_archived_template); no screen deletes through a save any more.
-- The answer now leaves archived templates out, as the app's own read does.
-- Same function otherwise; no data changes.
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

  -- Last writer wins per template, but two calls for the same owner must not
  -- interleave their upserts into a mixed snapshot.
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

    UPDATE public.templates
    SET name = btrim(entry->>'name'),
        config = entry->'config',
        updated_at = NOW()
    WHERE id = requested_id AND user_id = caller_id
    RETURNING id INTO persisted_id;

    IF persisted_id IS NULL THEN
      IF NOT plan_ok THEN
        RAISE EXCEPTION 'Saving templates needs the Pro plan.' USING HINT = 'plan';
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
