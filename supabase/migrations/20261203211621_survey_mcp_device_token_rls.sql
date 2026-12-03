-- The MCP edge function exchanges an approved opaque device token for a
-- short-lived, authenticated JWT for PostgREST. Unlike OAuth sessions, the
-- backing grant is an agent_links row. Check it on every RLS-backed request.
-- The 'sat:' client id cannot match the UUIDs in agent_access, so the
-- existing agent_can_write and restrictive storage policies keep it read-only.
create or replace function public.agent_session_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when coalesce(auth.jwt() ->> 'client_id', '') = '' then true
    when (auth.jwt() ->> 'client_id') like 'sat:%' then exists (
      select 1 from public.agent_links l
       where l.user_id = auth.uid()
         and 'sat:' || l.id::text = auth.jwt() ->> 'client_id'
         and l.status = 'approved'
         and l.token_hash = auth.jwt() ->> 'survey_device_token_hash'
         and l.token_expires_at > now()
         and 'read' = any(l.scopes)
    )
    else (
      exists (
        select 1 from auth.sessions s
         where s.id::text = auth.jwt() ->> 'session_id'
           and s.user_id = auth.uid()
           and (s.not_after is null or s.not_after > now())
      )
      and not exists (
        select 1 from auth.oauth_consents c
         where c.user_id = auth.uid()
           and c.client_id::text = auth.jwt() ->> 'client_id'
           and c.revoked_at is not null
      )
    )
  end;
$$;
