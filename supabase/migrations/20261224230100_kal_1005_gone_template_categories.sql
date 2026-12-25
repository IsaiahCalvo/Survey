-- KAL-1005: is a Category really gone, or can this person just not see it?
--
-- Row security hides an archived Template and one that was never shared the
-- same way, so the app can't tell them apart. This answers for one document:
-- which of these Category ids are in no Template that is still in use, looking
-- at the Templates linked to the document and at those of everyone who can
-- open it, their own and the ones shared with them. (Only the caller's shared
-- ones used to count: a Template shared with the lead looked gone to an editor,
-- whose app then took the Category off the lead's devices.) It reads only, names no Template, and says nothing (null) to
-- someone who can't open the document.

CREATE OR REPLACE FUNCTION public.gone_template_categories(p_document_id uuid, p_category_ids text[])
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_owner uuid;
  v_project uuid;
  v_template uuid;
BEGIN
  IF auth.uid() IS NULL OR public.is_guest_session()
     OR coalesce(array_length(p_category_ids, 1), 0) > 500
     OR NOT public.user_can_access_document(p_document_id, 'viewer') THEN
    RETURN NULL;
  END IF;
  SELECT user_id, project_id, template_id INTO v_owner, v_project, v_template
    FROM public.documents WHERE id = p_document_id;

  RETURN ARRAY(
    WITH people AS (
      SELECT auth.uid() AS id
      UNION SELECT v_owner
      UNION SELECT user_id FROM public.projects WHERE id = v_project
      UNION SELECT user_id FROM public.project_collaborators WHERE project_id = v_project
      UNION SELECT user_id FROM public.document_collaborators WHERE document_id = p_document_id
    ), in_reach AS (
      SELECT t.config FROM public.templates t
       WHERE t.user_archived_at IS NULL
         AND (t.user_id IN (SELECT id FROM people)
           OR t.id = v_template
           OR t.id IN (SELECT template_id FROM public.document_templates WHERE document_id = p_document_id)
           OR t.id IN (SELECT template_id FROM public.template_collaborators WHERE user_id IN (SELECT id FROM people)))
    ), held AS (
      SELECT found.id #>> '{}' AS id
        FROM in_reach,
             LATERAL jsonb_path_query(in_reach.config, '$.*[*].categories[*].id') AS found(id)
      UNION
      SELECT found.id #>> '{}'
        FROM in_reach,
             LATERAL jsonb_path_query(in_reach.config, '$.*[*].cats[*].id') AS found(id)
    )
    SELECT DISTINCT asked.id FROM unnest(p_category_ids) AS asked(id)
     WHERE asked.id IS NOT NULL AND asked.id NOT IN (SELECT held.id FROM held WHERE held.id IS NOT NULL)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.gone_template_categories(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gone_template_categories(uuid, text[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
