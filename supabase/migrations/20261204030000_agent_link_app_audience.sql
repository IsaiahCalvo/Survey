alter table public.agent_links
  -- Pending requests created by older clients describe Survey access.
  add column requested_apps text[] not null default array['survey'],
  add column allowed_apps text[] not null default array['survey', 'walkthru', 'plot'],
  add constraint agent_links_requested_apps_check check (
    cardinality(requested_apps) between 1 and 3
    and requested_apps <@ array['survey', 'walkthru', 'plot']
  ),
  add constraint agent_links_allowed_apps_check check (
    cardinality(allowed_apps) between 1 and 3
    and allowed_apps <@ array['survey', 'walkthru', 'plot']
  );

create or replace view public.agent_tokens with (security_invoker = true) as
  select user_id, token_hash, status, token_expires_at, scopes, allowed_apps
  from public.agent_links
  where status = 'approved' and token_hash is not null;

revoke all on public.agent_tokens from public, anon, authenticated;
grant select on public.agent_tokens to service_role;

create function public.preview_agent_link(p_user_code text)
returns table (agent_name text, requested_apps text[], requested_write boolean)
language sql stable security definer
set search_path = ''
as $$
  select l.agent_name, l.requested_apps, l.requested_write
  from public.agent_links l
  where auth.uid() is not null
    and not public.is_agent_session() and not public.is_guest_session()
    and l.user_code = upper(trim(p_user_code))
    and l.status = 'pending' and l.user_id is null and l.code_expires_at > now()
$$;

revoke all on function public.preview_agent_link(text) from public, anon;
grant execute on function public.preview_agent_link(text) to authenticated;

CREATE OR REPLACE FUNCTION public.approve_agent_link(p_user_code text, p_write boolean, p_allowed_apps text[])
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF public.is_agent_session() THEN
    RAISE EXCEPTION 'agents cannot approve agents' USING ERRCODE = '42501';
  END IF;
  IF public.is_guest_session() THEN
    RAISE EXCEPTION 'guests cannot link agents' USING ERRCODE = '42501';
  END IF;
  UPDATE public.agent_links
     SET user_id = auth.uid(), status = 'approved', approved_at = now(),
         allowed_apps = p_allowed_apps,
         scopes = case when p_write and requested_write then array['read', 'write'] else array['read'] end
   WHERE user_code = upper(trim(p_user_code))
     AND requested_apps = p_allowed_apps
     AND status = 'pending'
     AND user_id IS NULL
     AND code_expires_at > now()
  RETURNING agent_name INTO v_name;
  RETURN v_name;
END;
$$;

revoke all on function public.approve_agent_link(text, boolean, text[]) from public, anon;
grant execute on function public.approve_agent_link(text, boolean, text[]) to authenticated;

-- Older approval screens only describe Survey access.
create or replace function public.approve_agent_link(p_user_code text, p_write boolean)
returns text language sql set search_path = ''
as $$ select public.approve_agent_link(p_user_code, p_write, array['survey']) $$;

create or replace function public.approve_agent_link(p_user_code text)
returns text language sql set search_path = ''
as $$ select public.approve_agent_link(p_user_code, false, array['survey']) $$;

drop function public.list_connected_agent_links();
create function public.list_connected_agent_links()
returns table (id uuid, agent_name text, scopes text[], created_at timestamptz, last_used_at timestamptz, allowed_apps text[])
language sql stable security definer
set search_path = ''
as $$
  select link.id, link.agent_name, link.scopes, link.created_at, link.last_used_at, link.allowed_apps
  from public.agent_links as link
  where link.user_id = auth.uid()
    and link.status = 'approved'
    and link.token_hash is not null
    and (link.token_expires_at > now()
      or (link.refresh_token_hash is not null and link.refresh_expires_at > now()))
  order by link.created_at desc;
$$;

revoke all on function public.list_connected_agent_links() from public, anon;
grant execute on function public.list_connected_agent_links() to authenticated;
