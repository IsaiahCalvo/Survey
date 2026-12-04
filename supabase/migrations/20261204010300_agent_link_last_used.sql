alter table public.agent_links add column last_used_at timestamptz;

create function public.list_connected_agent_links()
returns table (id uuid, agent_name text, scopes text[], created_at timestamptz, last_used_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select link.id, link.agent_name, link.scopes, link.created_at, link.last_used_at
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
