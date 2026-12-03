-- #2000 (High, security): removing someone from a drawing must also take back
-- the survey template access that drawing gave them. Before this, a removed
-- Editor kept an active template_collaborators row and could still change the
-- template's categories and fields.
--
-- Rules (tester thread, 2026-12-02):
--   * Deactivate, never delete: a row the drawing gave is set to status
--     'document_removed', so nothing is lost and a new share turns it back on.
--   * A template invite the person accepted is their own grant: never touched.
--   * The template's owner is never touched.
--   * A person keeps the best role any drawing that links the template still
--     gives them (document_templates): editor or owner -> editor, viewer or
--     commenter -> viewer. No drawing left -> deactivated. Viewer only left ->
--     an editor row goes down to viewer.
--   * Guests never got template access (claim_document_templates refuses
--     them), so guest links do not count here.
--
-- Runs from triggers on document_collaborators, project_collaborators and
-- document_templates, and from resync_template_grants (the template owner's
-- client asks for it when it sees someone who is no longer a member). Old
-- stale rows are deactivated the same way at the end of this file.

BEGIN;

-- The role a person has on a drawing right now, without guest links.
CREATE OR REPLACE FUNCTION public.document_role_for_user(p_user UUID, p_doc UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner UUID;
    v_project UUID;
    v_archived TIMESTAMPTZ;
    v_role TEXT;
BEGIN
    IF p_user IS NULL OR p_doc IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT user_id, project_id, user_archived_at
      INTO v_owner, v_project, v_archived
      FROM public.documents
     WHERE id = p_doc;

    IF v_owner IS NULL THEN
        RETURN NULL;
    END IF;

    -- KAL-426: an archived drawing exists only for its owner.
    IF v_archived IS NOT NULL THEN
        RETURN CASE WHEN v_owner = p_user THEN 'owner' ELSE NULL END;
    END IF;

    IF v_owner = p_user THEN
        RETURN 'owner';
    END IF;

    SELECT role INTO v_role
      FROM public.document_collaborators
     WHERE document_id = p_doc AND user_id = p_user AND status = 'active';

    IF v_role IS NULL AND v_project IS NOT NULL THEN
        SELECT role INTO v_role
          FROM public.project_collaborators
         WHERE project_id = v_project AND user_id = p_user AND status = 'active';

        IF v_role IS NULL THEN
            SELECT 'owner' INTO v_role
              FROM public.projects
             WHERE id = v_project AND user_id = p_user;
        END IF;
    END IF;

    RETURN v_role;
END;
$$;

REVOKE ALL ON FUNCTION public.document_role_for_user(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Bring one person's drawing-given rows on these templates in line with the
-- drawings that still link them. Returns how many rows changed.
CREATE OR REPLACE FUNCTION public.sync_document_template_grants(p_user UUID, p_template_ids UUID[])
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_row RECORD;
    v_rank INTEGER;
    v_count INTEGER := 0;
BEGIN
    IF p_user IS NULL OR p_template_ids IS NULL OR cardinality(p_template_ids) = 0 THEN
        RETURN 0;
    END IF;
    -- The account is being deleted: its rows go with it.
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user) THEN
        RETURN 0;
    END IF;

    FOR v_row IN
        SELECT tc.id, tc.template_id, tc.role
          FROM public.template_collaborators tc
          JOIN public.templates t ON t.id = tc.template_id
         WHERE tc.user_id = p_user
           AND tc.template_id = ANY (p_template_ids)
           AND COALESCE(tc.status, 'active') = 'active'
           AND tc.role IN ('viewer', 'editor')
           AND t.user_id <> p_user
           AND NOT EXISTS (
               SELECT 1 FROM public.template_invites i
                WHERE i.template_id = tc.template_id
                  AND i.accepted_by = p_user
           )
    LOOP
        SELECT COALESCE(MAX(
                 CASE lower(public.document_role_for_user(p_user, dt.document_id))
                   WHEN 'owner'     THEN 2
                   WHEN 'editor'    THEN 2
                   WHEN 'commenter' THEN 1
                   WHEN 'viewer'    THEN 1
                   ELSE 0
                 END), 0)
          INTO v_rank
          FROM public.document_templates dt
          JOIN public.templates t ON t.id = dt.template_id
         WHERE dt.template_id = v_row.template_id
           AND t.user_id = dt.linked_by;

        IF v_rank = 0 THEN
            UPDATE public.template_collaborators
               SET status = 'document_removed', updated_at = now()
             WHERE id = v_row.id;
            v_count := v_count + 1;
        ELSIF v_rank = 1 AND v_row.role = 'editor' THEN
            UPDATE public.template_collaborators
               SET role = 'viewer', updated_at = now()
             WHERE id = v_row.id;
            v_count := v_count + 1;
        END IF;
    END LOOP;

    RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_document_template_grants(UUID, UUID[]) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Removed from a drawing, switched off, or moved to a lower role.
CREATE OR REPLACE FUNCTION public.tg_document_collaborator_template_access()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_templates UUID[];
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id
       AND NEW.document_id IS NOT DISTINCT FROM OLD.document_id
       AND NEW.status IS NOT DISTINCT FROM OLD.status
       AND NEW.role IS NOT DISTINCT FROM OLD.role THEN
        RETURN NULL;
    END IF;

    SELECT array_agg(dt.template_id) INTO v_templates
      FROM public.document_templates dt
     WHERE dt.document_id = OLD.document_id;

    IF v_templates IS NOT NULL THEN
        PERFORM public.sync_document_template_grants(OLD.user_id, v_templates);
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS document_collaborator_template_access ON public.document_collaborators;
CREATE TRIGGER document_collaborator_template_access
    AFTER DELETE OR UPDATE OF status, role, user_id, document_id ON public.document_collaborators
    FOR EACH ROW EXECUTE FUNCTION public.tg_document_collaborator_template_access();

-- Removed from a project: every drawing in it.
CREATE OR REPLACE FUNCTION public.tg_project_collaborator_template_access()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_templates UUID[];
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id
       AND NEW.project_id IS NOT DISTINCT FROM OLD.project_id
       AND NEW.status IS NOT DISTINCT FROM OLD.status
       AND NEW.role IS NOT DISTINCT FROM OLD.role THEN
        RETURN NULL;
    END IF;

    SELECT array_agg(DISTINCT dt.template_id) INTO v_templates
      FROM public.document_templates dt
      JOIN public.documents d ON d.id = dt.document_id
     WHERE d.project_id = OLD.project_id;

    IF v_templates IS NOT NULL THEN
        PERFORM public.sync_document_template_grants(OLD.user_id, v_templates);
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS project_collaborator_template_access ON public.project_collaborators;
CREATE TRIGGER project_collaborator_template_access
    AFTER DELETE OR UPDATE OF status, role, user_id, project_id ON public.project_collaborators
    FOR EACH ROW EXECUTE FUNCTION public.tg_project_collaborator_template_access();

-- A drawing stops using a template (or the drawing is deleted).
CREATE OR REPLACE FUNCTION public.tg_document_template_unlinked()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user UUID;
BEGIN
    FOR v_user IN
        SELECT tc.user_id
          FROM public.template_collaborators tc
         WHERE tc.template_id = OLD.template_id
           AND COALESCE(tc.status, 'active') = 'active'
    LOOP
        PERFORM public.sync_document_template_grants(v_user, ARRAY[OLD.template_id]);
    END LOOP;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS document_template_unlinked ON public.document_templates;
CREATE TRIGGER document_template_unlinked
    AFTER DELETE ON public.document_templates
    FOR EACH ROW EXECUTE FUNCTION public.tg_document_template_unlinked();

REVOKE ALL ON FUNCTION public.tg_document_collaborator_template_access() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_project_collaborator_template_access() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_document_template_unlinked() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The template owner's client: "check everyone on these templates of mine".
-- Only lowers or switches off rows the drawings no longer back.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resync_template_grants(p_template_ids UUID[])
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_mine UUID[];
    v_user UUID;
    v_count INTEGER := 0;
BEGIN
    IF auth.uid() IS NULL OR public.is_guest_session() THEN
        RETURN 0;
    END IF;

    SELECT array_agg(t.id) INTO v_mine
      FROM public.templates t
     WHERE t.id = ANY (COALESCE(p_template_ids, ARRAY[]::UUID[]))
       AND t.user_id = auth.uid();

    IF v_mine IS NULL THEN
        RETURN 0;
    END IF;

    FOR v_user IN
        SELECT DISTINCT tc.user_id
          FROM public.template_collaborators tc
         WHERE tc.template_id = ANY (v_mine)
           AND COALESCE(tc.status, 'active') = 'active'
    LOOP
        v_count := v_count + public.sync_document_template_grants(v_user, v_mine);
    END LOOP;
    RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.resync_template_grants(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resync_template_grants(UUID[]) TO authenticated;

-- ---------------------------------------------------------------------------
-- A new share turns a 'document_removed' row back on (copy of the
-- 20261028070000_guest_links.sql version, plus that one case).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_document_templates(p_document_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role  TEXT;
    v_email TEXT;
    v_count INTEGER := 0;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'claim_document_templates: must be authenticated';
    END IF;

    -- Reached only through a guest link: nothing that outlives the link.
    IF public.is_guest_session() OR public.document_access_is_guest_only(p_document_id) THEN
        RETURN 0;
    END IF;

    IF public.user_can_access_document(p_document_id, 'editor') THEN
        v_role := 'editor';
    ELSIF public.user_can_access_document(p_document_id, 'viewer') THEN
        v_role := 'viewer';
    ELSE
        RETURN 0;
    END IF;

    SELECT email::TEXT INTO v_email FROM auth.users WHERE id = auth.uid();

    INSERT INTO public.template_collaborators (template_id, user_id, email, role, status, invited_by)
    SELECT dt.template_id, auth.uid(), v_email, v_role, 'active', dt.linked_by
      FROM public.document_templates dt
      JOIN public.templates t ON t.id = dt.template_id
     WHERE dt.document_id = p_document_id
       AND t.user_id = dt.linked_by          -- the linker still owns it
       AND t.user_id <> auth.uid()
       AND t.user_archived_at IS NULL
    ON CONFLICT (template_id, user_id) DO UPDATE
       SET role = CASE
                    WHEN public.template_collaborators.status = 'document_removed' THEN EXCLUDED.role
                    ELSE 'editor'
                  END,
           status = 'active',
           updated_at = now()
     WHERE (public.template_collaborators.status = 'active'
            AND public.template_collaborators.role = 'viewer'
            AND EXCLUDED.role = 'editor')
        OR public.template_collaborators.status = 'document_removed';

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

-- ---------------------------------------------------------------------------
-- Old stale rows: people already removed before this change. Same rule,
-- status change only (live check 2026-12-02: 0 rows match).
-- ---------------------------------------------------------------------------
DO $$
DECLARE
    v_pair RECORD;
BEGIN
    FOR v_pair IN
        SELECT tc.user_id, array_agg(tc.template_id) AS template_ids
          FROM public.template_collaborators tc
         WHERE COALESCE(tc.status, 'active') = 'active'
           AND tc.role IN ('viewer', 'editor')
           AND EXISTS (SELECT 1 FROM public.document_templates dt WHERE dt.template_id = tc.template_id)
         GROUP BY tc.user_id
    LOOP
        PERFORM public.sync_document_template_grants(v_pair.user_id, v_pair.template_ids);
    END LOOP;
END;
$$;

COMMIT;
