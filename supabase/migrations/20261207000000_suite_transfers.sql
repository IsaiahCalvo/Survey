create table public.suite_transfers (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  source_app text not null check (source_app in ('survey', 'walkthru', 'plot')),
  target_app text not null check (target_app in ('survey', 'walkthru', 'plot') and target_app <> source_app),
  kind text not null default 'kvjob' check (kind = 'kvjob'),
  title text not null default '' check (char_length(title) <= 200),
  r2_key text,
  bytes bigint check (bytes between 1 and 157286400),
  status text not null default 'pending' check (status in ('pending', 'ready', 'consumed', 'failed')),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object' and octet_length(metadata::text) <= 32768),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);

create index suite_transfers_project_recent on public.suite_transfers (project_id, created_at desc);
alter table public.suite_transfers enable row level security;
revoke all on public.suite_transfers from public, anon, authenticated;

create function public.suite_create_transfer(
  p_project_id uuid, p_source_app text, p_target_app text, p_title text,
  p_bytes bigint, p_kind text default 'kvjob', p_metadata jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
  v_key text := 'suite-transfers/' || p_project_id || '/' || v_id || '.kvjob';
  v_expires timestamptz;
begin
  if auth.uid() is null or not coalesce(public.user_can_access_project(p_project_id, 'editor'), false) then
    raise insufficient_privilege;
  end if;
  if p_bytes is null or p_bytes not between 1 and 157286400 then
    raise invalid_parameter_value;
  end if;
  insert into public.suite_transfers (id, project_id, source_app, target_app, title, bytes, kind, metadata, r2_key, created_by)
  values (v_id, p_project_id, p_source_app, p_target_app, p_title, p_bytes, p_kind, p_metadata, v_key, auth.uid())
  returning expires_at into v_expires;
  return jsonb_build_object('id', v_id, 'r2_key', v_key, 'expires_at', v_expires);
end;
$$;

create function public.suite_commit_transfer(p_transfer_id uuid, p_bytes bigint)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  update public.suite_transfers t set status = 'ready', bytes = p_bytes
  where t.id = p_transfer_id and t.expires_at > now()
    and t.status in ('pending', 'ready') and t.bytes = p_bytes
    and (t.created_by = auth.uid() or public.user_can_access_project(t.project_id, 'editor'));
  if not found then raise insufficient_privilege; end if;
  return true;
end;
$$;

-- Only the edge function can commit an object after checking its size in R2.
create function public.suite_commit_verified_transfer(p_transfer_id uuid, p_bytes bigint, p_actor uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor)::text, true);
  return public.suite_commit_transfer(p_transfer_id, p_bytes);
end;
$$;

create function public.suite_get_transfer(p_transfer_id uuid)
returns public.suite_transfers
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_transfer public.suite_transfers;
begin
  select * into v_transfer from public.suite_transfers
  where id = p_transfer_id and expires_at > now();
  if not found or auth.uid() is null or not coalesce(
    public.user_can_access_project(v_transfer.project_id, 'viewer'), false
  ) then return null; end if;
  return v_transfer;
end;
$$;

create function public.suite_list_project_transfers(p_project_id uuid)
returns setof public.suite_transfers
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not coalesce(public.user_can_access_project(p_project_id, 'viewer'), false) then
    raise insufficient_privilege;
  end if;
  return query select * from public.suite_transfers
  where project_id = p_project_id and status = 'ready' and expires_at > now()
  order by created_at desc limit 100;
end;
$$;

create function public.suite_list_project_assets(p_project_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_documents jsonb;
  v_walkthroughs jsonb := '[]'::jsonb;
  v_plot_jobs jsonb;
begin
  if auth.uid() is null or not coalesce(public.user_can_access_project(p_project_id, 'viewer'), false) then
    raise insufficient_privilege;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'name', d.name,
    'project_item_ids', coalesce((
      select jsonb_agg(i.id order by i.id)
      from public.project_items i
      where i.project_id = p_project_id and i.archived_at is null
        and i.links @> jsonb_build_array(jsonb_build_object('document_id', d.id))
    ), '[]'::jsonb)
  ) order by d.name, d.id), '[]'::jsonb)
  into v_documents from public.documents d where d.project_id = p_project_id and d.archived is not true;
  if to_regclass('public.project_walkthroughs') is not null and to_regclass('walkthru.walkthroughs') is not null then
    execute $walks$
      select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name) order by w.name, w.id), '[]'::jsonb)
      from public.project_walkthroughs pw join walkthru.walkthroughs w on w.id = pw.walkthrough_id
      where pw.project_id = $1 and w.deleted_at is null
    $walks$ into v_walkthroughs using p_project_id;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'sheets', sheets) order by name, id), '[]'::jsonb)
  into v_plot_jobs from plot.jobs where project_id = p_project_id and removed_at is null;
  return jsonb_build_object('project_id', p_project_id, 'documents', v_documents,
    'walkthroughs', v_walkthroughs, 'plot_jobs', v_plot_jobs);
end;
$$;

revoke all on function public.suite_commit_transfer(uuid, bigint) from public, anon, authenticated;
revoke all on function public.suite_commit_verified_transfer(uuid, bigint, uuid) from public, anon, authenticated;
grant execute on function public.suite_commit_verified_transfer(uuid, bigint, uuid) to service_role;
revoke all on function public.suite_create_transfer(uuid, text, text, text, bigint, text, jsonb),
  public.suite_get_transfer(uuid), public.suite_list_project_transfers(uuid), public.suite_list_project_assets(uuid)
  from public, anon;
grant execute on function public.suite_create_transfer(uuid, text, text, text, bigint, text, jsonb),
  public.suite_get_transfer(uuid), public.suite_list_project_transfers(uuid), public.suite_list_project_assets(uuid)
  to authenticated;
