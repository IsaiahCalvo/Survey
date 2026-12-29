-- KAL-1017: Walkthru Pro bought on its own counts for Projects.
--
-- Projects, their people and their invites are shared by the three apps, but
-- every rule about them read the Survey plan alone. A person with Walkthru Pro
-- and Survey Free was refused a second Project ("Your plan allows 1 active
-- project."), could not invite anyone to a Project ("You don't have permission
-- to do this.") or have the invite emailed, and came in as a Viewer when
-- invited as an Editor, while each app can be bought and used alone.
-- Walkthru's plan is `account_plan` in the account's app metadata, which only
-- the server writes.
--
-- Nothing else changes: Survey's own limits (documents, storage, templates)
-- still read the Survey plan. The file can run twice.
begin;

create or replace function public.has_walkthru_paid_plan(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1 from auth.users u
     where u.id = coalesce(auth.uid(), p_user_id)
       and u.raw_app_meta_data ->> 'account_plan' in ('pro', 'enterprise', 'developer'));
$function$;
revoke all on function public.has_walkthru_paid_plan(uuid) from public, anon;
grant execute on function public.has_walkthru_paid_plan(uuid) to authenticated, service_role;

create or replace function public.get_project_limit(p_user_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if get_user_tier(p_user_id)::text in ('pro', 'enterprise', 'developer') or has_walkthru_paid_plan(p_user_id) then
    return 999999;
  end if;
  return 1;
end;
$function$;

CREATE OR REPLACE FUNCTION public.is_project_accessible(p_project_id uuid, p_user_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    user_tier_text TEXT;
    is_active BOOLEAN;
    project_user_id UUID;
BEGIN
    p_user_id := COALESCE(auth.uid(), p_user_id);

    SELECT user_id INTO project_user_id
    FROM projects
    WHERE id = p_project_id;

    IF project_user_id != p_user_id THEN
        RETURN false;
    END IF;

    user_tier_text := get_user_tier(p_user_id)::text;

    IF user_tier_text IN ('pro', 'enterprise', 'developer') OR has_walkthru_paid_plan(p_user_id) THEN
        RETURN true;
    END IF;

    SELECT COALESCE(ps.is_active, true) INTO is_active
    FROM project_status ps
    WHERE ps.project_id = p_project_id;

    RETURN is_active;
END;
$function$;

CREATE OR REPLACE FUNCTION public.kal31_accept_project_invite(invite_token text)
 RETURNS TABLE(status text, project_id uuid, effective_role text, intended_role text, upgrade_required boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
    v_invite       public.project_invites%ROWTYPE;
    v_caller_email TEXT;
    v_caller_tier  TEXT;
    v_final_role   TEXT;
    v_needs_upg    BOOLEAN := FALSE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'kal31_accept_project_invite: must be authenticated';
    END IF;

    SELECT * INTO v_invite FROM public.project_invites WHERE token = invite_token LIMIT 1;

    IF NOT FOUND THEN
        status := 'invalid'; project_id := NULL; effective_role := NULL;
        intended_role := NULL; upgrade_required := FALSE;
        RETURN NEXT; RETURN;
    END IF;

    IF v_invite.revoked_at IS NOT NULL THEN
        status := 'revoked'; project_id := v_invite.project_id; effective_role := NULL;
        intended_role := v_invite.intended_role; upgrade_required := FALSE;
        RETURN NEXT; RETURN;
    END IF;

    IF v_invite.expires_at < now() THEN
        status := 'expired'; project_id := v_invite.project_id; effective_role := NULL;
        intended_role := v_invite.intended_role; upgrade_required := FALSE;
        RETURN NEXT; RETURN;
    END IF;

    -- A used link answers "already accepted" only to the account that used
    -- it. Anyone else is the wrong account: they never had this access (#2363).
    SELECT u.email::TEXT INTO v_caller_email FROM auth.users u WHERE u.id = auth.uid();
    IF v_invite.accepted_at IS NOT NULL AND (
         public.is_guest_session()
         OR (v_invite.accepted_by IS NOT NULL AND v_invite.accepted_by IS DISTINCT FROM auth.uid())
         OR (v_invite.accepted_by IS NULL AND v_invite.target_email IS NOT NULL
             AND LOWER(v_invite.target_email) IS DISTINCT FROM LOWER(v_caller_email))
       ) THEN
        status := 'wrong_account';
        project_id := v_invite.project_id; effective_role := NULL;
        intended_role := v_invite.intended_role; upgrade_required := FALSE;
        RETURN NEXT; RETURN;
    END IF;

    IF v_invite.accepted_at IS NOT NULL THEN
        status := 'already_accepted'; project_id := v_invite.project_id;
        effective_role := v_invite.accepted_role; intended_role := v_invite.intended_role;
        upgrade_required := FALSE;
        RETURN NEXT; RETURN;
    END IF;

    SELECT email::TEXT INTO v_caller_email FROM auth.users WHERE id = auth.uid();
    IF public.is_guest_session() OR (v_invite.target_email IS NOT NULL AND LOWER(v_invite.target_email) IS DISTINCT FROM LOWER(v_caller_email)) THEN
        status := 'wrong_account'; project_id := v_invite.project_id; effective_role := NULL;
        intended_role := v_invite.intended_role; upgrade_required := FALSE;
        RETURN NEXT; RETURN;
    END IF;

    SELECT COALESCE(s.tier::TEXT, 'free') INTO v_caller_tier
      FROM public.user_subscriptions s
     WHERE s.user_id = auth.uid()
     LIMIT 1;
    v_caller_tier := COALESCE(v_caller_tier, 'free');
    IF v_caller_tier IN ('free', 'pro') AND public._company_seated(auth.uid()) THEN
        v_caller_tier := 'enterprise';
    END IF;
    IF v_caller_tier = 'free' AND public.has_walkthru_paid_plan(auth.uid()) THEN
        v_caller_tier := 'pro';
    END IF;

    IF v_invite.intended_role IN ('editor', 'owner') AND v_caller_tier = 'free' THEN
        v_final_role := 'viewer';
        v_needs_upg := TRUE;
    ELSE
        v_final_role := v_invite.intended_role;
    END IF;

    INSERT INTO public.project_collaborators (project_id, user_id, email, role, status, invited_by)
    VALUES (v_invite.project_id, auth.uid(), v_caller_email, v_final_role, 'active', v_invite.created_by)
    ON CONFLICT (project_id, user_id) DO UPDATE
       SET role = EXCLUDED.role,
           status = 'active';

    UPDATE public.project_invites
       SET accepted_at = now(), accepted_by = auth.uid(), accepted_role = v_final_role
     WHERE id = v_invite.id;

    status := 'accepted';
    project_id := v_invite.project_id;
    effective_role := v_final_role;
    intended_role := v_invite.intended_role;
    upgrade_required := v_needs_upg;
    RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_email_send(p_template text, p_recipient text, p_is_invite boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_uid UUID;
    v_recent INTEGER;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RETURN 'error';
    END IF;

    -- One claim per person at a time, so parallel calls cannot all read the
    -- same count and all pass.
    PERFORM pg_advisory_xact_lock(hashtextextended('email_send:' || v_uid::text, 0));

    -- KAL-31 locked spec: free users cannot create invites. Enforced here so
    -- a direct function call cannot dodge the UI gate.
    -- Walkthru Pro counts too: its people invite to a Project (KAL-1017).
    IF p_is_invite AND public.get_user_tier(v_uid)::text = 'free' AND NOT public.has_walkthru_paid_plan(v_uid) THEN
        RETURN 'invite_blocked_free_tier';
    END IF;

    -- send-invite-email already charged this invite as 'auth-invite' and is
    -- now falling back to send-email for an existing account: one email, one
    -- charge.
    -- The pass is used up on the spot (the row is relabelled, and still
    -- counts toward the hourly cap), so it covers exactly one fallback.
    IF p_template IN ('document-invite', 'document-shared') THEN
        UPDATE public.email_send_events
           SET template = 'auth-invite-fallback'
         WHERE id = (
            SELECT e.id FROM public.email_send_events e
            WHERE e.user_id = v_uid
              AND e.template = 'auth-invite'
              AND e.recipient = left(lower(p_recipient), 320)
              AND e.created_at > now() - interval '5 minutes'
            ORDER BY e.created_at DESC
            LIMIT 1
         );
        IF FOUND THEN
            RETURN 'allowed';
        END IF;
    END IF;

    -- Rolling-hour cap.
    SELECT COUNT(*) INTO v_recent
    FROM public.email_send_events
    WHERE user_id = v_uid
      AND created_at > now() - interval '1 hour';
    IF v_recent >= 30 THEN
        RETURN 'rate_limited';
    END IF;

    -- Security notices go only to the account's own address; a few an hour
    -- is plenty, and more would only spend the shared email quota.
    IF p_template = 'profile-change' THEN
        SELECT COUNT(*) INTO v_recent
        FROM public.email_send_events
        WHERE user_id = v_uid
          AND template = 'profile-change'
          AND created_at > now() - interval '1 hour';
        IF v_recent >= 5 THEN
            RETURN 'rate_limited';
        END IF;
    END IF;

    -- Opportunistic hygiene: drop this user's stale ledger rows so the table
    -- stays bounded without a scheduled job.
    DELETE FROM public.email_send_events
    WHERE user_id = v_uid
      AND created_at < now() - interval '2 days';

    INSERT INTO public.email_send_events (user_id, template, recipient)
    VALUES (v_uid, left(p_template, 64), left(lower(p_recipient), 320));

    RETURN 'allowed';
END;
$function$;

alter policy project_invites_need_paid_plan on public.project_invites
  with check (
    (public.get_user_tier((select auth.uid())))::text <> 'free'
    or public.has_walkthru_paid_plan((select auth.uid()))
  );

commit;
