-- KAL-1046: someone on Free who accepts an Editor invite gets Viewer, and the
-- app tells them "Your Editor role is saved and turns on when your plan
-- includes it". Nothing turned it on: they could pay for Pro and still not
-- edit. Now the saved role comes on when a plan or a company seat starts.
--
-- A role the owner has changed by hand since then is left alone: changing it
-- moves updated_at past the moment the invite was accepted.

DROP TRIGGER IF EXISTS trigger_update_template_collaborators_updated_at ON public.template_collaborators;
CREATE TRIGGER trigger_update_template_collaborators_updated_at
  BEFORE UPDATE ON public.template_collaborators
  FOR EACH ROW EXECUTE FUNCTION public.update_document_tables_updated_at();

CREATE OR REPLACE FUNCTION public.turn_on_saved_invite_roles(p_user uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_kind text;
  v_turned integer := 0;
  v_count integer;
BEGIN
  -- The same rule as accepting an invite: any plan but Free, or a company
  -- seat. (has_walkthru_paid_plan() reads the caller, who here may be the
  -- company's admin, so the plan is read for p_user.)
  IF NOT (
    EXISTS (SELECT 1 FROM public.user_subscriptions s WHERE s.user_id = p_user AND s.tier::text <> 'free')
    OR public._company_seated(p_user)
    OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user
                AND u.raw_app_meta_data ->> 'account_plan' IN ('pro', 'enterprise', 'developer'))
  ) THEN
    RETURN 0;
  END IF;

  FOREACH v_kind IN ARRAY ARRAY['project', 'document', 'template'] LOOP
    EXECUTE format($q$
      WITH saved AS (
        SELECT DISTINCT ON (i.%1$I) i.id AS invite_id, c.id AS member_id, i.intended_role
          FROM public.%2$I i
          JOIN public.%3$I c ON c.%1$I = i.%1$I AND c.user_id = i.accepted_by
         WHERE i.accepted_by = $1
           AND i.accepted_role = 'viewer'
           AND i.intended_role IN ('editor', 'owner')
           AND i.revoked_at IS NULL
           AND c.role = 'viewer'
           AND c.status = 'active'
           AND c.updated_at <= i.accepted_at
         ORDER BY i.%1$I, i.accepted_at DESC
      ), turned AS (
        UPDATE public.%3$I c SET role = saved.intended_role
          FROM saved WHERE c.id = saved.member_id
        RETURNING c.id
      )
      UPDATE public.%2$I i SET accepted_role = saved.intended_role
        FROM saved WHERE i.id = saved.invite_id
    $q$, v_kind || '_id', v_kind || '_invites', v_kind || '_collaborators')
    USING p_user;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_turned := v_turned + v_count;
  END LOOP;
  RETURN v_turned;
END;
$function$;

REVOKE ALL ON FUNCTION public.turn_on_saved_invite_roles(uuid) FROM PUBLIC, anon, authenticated;

-- A fault here must never stop a payment or a new company member from saving.
CREATE OR REPLACE FUNCTION public.tg_turn_on_saved_invite_roles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user uuid;
BEGIN
  BEGIN
    IF TG_TABLE_NAME = 'organizations' THEN
      FOR v_user IN SELECT m.user_id FROM public.organization_members m WHERE m.organization_id = NEW.id LOOP
        PERFORM public.turn_on_saved_invite_roles(v_user);
      END LOOP;
    ELSIF TG_TABLE_NAME = 'users' THEN
      PERFORM public.turn_on_saved_invite_roles(NEW.id);
    ELSE
      PERFORM public.turn_on_saved_invite_roles(NEW.user_id);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'turn_on_saved_invite_roles failed: %', SQLERRM;
  END;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.tg_turn_on_saved_invite_roles() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS saved_invite_roles_on_plan ON public.user_subscriptions;
CREATE TRIGGER saved_invite_roles_on_plan
  AFTER INSERT OR UPDATE OF tier ON public.user_subscriptions
  FOR EACH ROW WHEN (NEW.tier::text <> 'free')
  EXECUTE FUNCTION public.tg_turn_on_saved_invite_roles();

DROP TRIGGER IF EXISTS saved_invite_roles_on_seat ON public.organization_members;
CREATE TRIGGER saved_invite_roles_on_seat
  AFTER INSERT ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION public.tg_turn_on_saved_invite_roles();

DROP TRIGGER IF EXISTS saved_invite_roles_on_company_plan ON public.organizations;
CREATE TRIGGER saved_invite_roles_on_company_plan
  AFTER UPDATE OF billing_status, seat_limit ON public.organizations
  FOR EACH ROW WHEN (NEW.billing_status IN ('active', 'trialing'))
  EXECUTE FUNCTION public.tg_turn_on_saved_invite_roles();

-- A Walkthru plan counts too, as it does when an invite is accepted.
DROP TRIGGER IF EXISTS saved_invite_roles_on_walkthru_plan ON auth.users;
CREATE TRIGGER saved_invite_roles_on_walkthru_plan
  AFTER UPDATE OF raw_app_meta_data ON auth.users
  FOR EACH ROW WHEN (
    NEW.raw_app_meta_data ->> 'account_plan' IN ('pro', 'enterprise', 'developer')
    AND NEW.raw_app_meta_data ->> 'account_plan' IS DISTINCT FROM OLD.raw_app_meta_data ->> 'account_plan')
  EXECUTE FUNCTION public.tg_turn_on_saved_invite_roles();

-- Whether the caller holds the whole Suite now, so Settings can name it. The
-- row rule on suite_entitlements reads auth.users, which a signed-in person
-- can't, so the app asks this instead of reading the table.
create or replace function public.holds_suite_plan()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.suite_entitlements e
      join auth.users u on lower(u.email::text) = e.email
     where u.id = auth.uid()
       and u.email_confirmed_at is not null
       and e.plan = 'suite'
       and e.status in ('active', 'trialing', 'past_due')
  );
$$;
revoke all on function public.holds_suite_plan() from public, anon;
grant execute on function public.holds_suite_plan() to authenticated;
