begin;

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_email text;
  v_denied jsonb := jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'Your company asks you to sign in with your work account. Choose "Sign in with company SSO".'));
begin
  v_user := (event->>'user_id')::uuid;
  select lower(btrim(email)) into strict v_email from auth.users where id = v_user;
  if not public._amr_has_sso(event->'claims'->'amr') then
    if public._sso_required_for_email(v_email) then return v_denied; end if;
    return event;
  end if;
  if exists (
    select 1 from public.organization_domains d
    join public.organizations o on o.id = d.organization_id
    join auth.sso_providers p on p.id = o.sso_provider_id
    join auth.sso_domains sd on sd.sso_provider_id = p.id and lower(sd.domain) = d.domain
    cross join lateral jsonb_array_elements(event->'claims'->'amr') amr
    where d.domain = split_part(v_email, '@', 2)
      and d.verified_at is not null
      and coalesce((to_jsonb(p)->>'disabled')::boolean, false) = false
      and amr->>'method' like 'sso%'
      and amr->>'provider' = p.id::text
  ) then
    return event;
  end if;
  return v_denied;
exception when others then
  return v_denied;
end;
$$;

create or replace function public.agent_links_cap_pending_per_ip()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  unknown_hash constant text := encode(sha256(convert_to('agent-start:unknown-ip', 'UTF8')), 'hex');
begin
  if new.status is distinct from 'pending' then return new; end if;
  new.client_ip_hash := coalesce(new.client_ip_hash, unknown_hash);
  perform pg_advisory_xact_lock(hashtextextended('agent_links_ip:' || new.client_ip_hash, 0));
  if (select count(*) from public.agent_links
      where status = 'pending' and code_expires_at > now()
        and (client_ip_hash = new.client_ip_hash or
             (client_ip_hash is null and new.client_ip_hash = unknown_hash))) >= 5 then
    raise exception 'agent_link_ip_limit' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create table public.edge_rate_limits (
  key text primary key,
  hits timestamptz[] not null,
  updated_at timestamptz not null
);
alter table public.edge_rate_limits enable row level security;
revoke all on public.edge_rate_limits from public, anon, authenticated;
create index edge_rate_limits_updated_at on public.edge_rate_limits(updated_at);

create function public.consume_edge_rate_limit(p_key text, p_limit integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz;
  v_hits timestamptz[];
begin
  perform pg_advisory_xact_lock(hashtextextended('edge-rate:' || p_key, 0));
  v_now := clock_timestamp();
  select array(select hit from unnest(hits) hit where hit > v_now - interval '1 minute' order by hit)
    into v_hits from public.edge_rate_limits where key = p_key;
  if cardinality(v_hits) >= p_limit then
    return greatest(1, ceil(extract(epoch from v_hits[1] + interval '1 minute' - v_now))::integer);
  end if;
  insert into public.edge_rate_limits values (p_key, array_append(v_hits, v_now), v_now)
    on conflict (key) do update set hits = excluded.hits, updated_at = excluded.updated_at;
  delete from public.edge_rate_limits where key in (
    select key from public.edge_rate_limits where updated_at < v_now - interval '10 minutes'
    limit 20 for update skip locked
  );
  return 0;
end;
$$;
revoke all on function public.consume_edge_rate_limit(text, integer) from public, anon, authenticated;
grant execute on function public.consume_edge_rate_limit(text, integer) to service_role;
insert into storage.buckets (id, name, public, file_size_limit)
values ('survey-agent-kvjobs', 'survey-agent-kvjobs', false, 67108864);
create policy "Agent job uploads belong to the caller" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'survey-agent-kvjobs'
    and (storage.foldername(name)) = array[(select auth.uid())::text, 'input']
  );
create policy "Agent job inputs readable by the caller" on storage.objects
  for select to authenticated using (
    bucket_id = 'survey-agent-kvjobs'
    and (storage.foldername(name)) = array[(select auth.uid())::text, 'input']
  );
commit;
