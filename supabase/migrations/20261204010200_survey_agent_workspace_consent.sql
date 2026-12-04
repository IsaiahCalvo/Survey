alter table public.agent_links add column if not exists requested_write boolean not null default false;

CREATE OR REPLACE FUNCTION public.approve_agent_link(p_user_code text, p_write boolean)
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
         scopes = case when p_write and requested_write then array['read', 'write'] else array['read'] end
   WHERE user_code = upper(trim(p_user_code))
     AND status = 'pending'
     AND user_id IS NULL
     AND code_expires_at > now()
  RETURNING agent_name INTO v_name;
  RETURN v_name;
END;
$$;

revoke all on function public.approve_agent_link(text, boolean) from public, anon;
grant execute on function public.approve_agent_link(text, boolean) to authenticated;

create or replace function public.agent_can_write()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when coalesce(auth.jwt() ->> 'client_id', '') = '' then true
    when (auth.jwt() ->> 'client_id') like 'sat:%' then public.agent_session_ok() and exists (
      select 1 from public.agent_links l
       where l.user_id = auth.uid() and 'sat:' || l.id::text = auth.jwt() ->> 'client_id'
         and 'write' = any(l.scopes)
    )
    else exists (
      select 1 from public.agent_access a
       where a.user_id = auth.uid() and a.client_id::text = auth.jwt() ->> 'client_id' and a.can_write
    )
  end;
$$;
