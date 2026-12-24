-- KAL-1001: "Send to Survey", "Send to Plot" and "Send to Walkthru" can send a
-- file on its own, with no Project. Such a transfer belongs to the person who
-- sent it: only they can open it in the other app. A transfer in a Project
-- keeps its rules, and so do the grants.
alter table public.suite_transfers alter column project_id drop not null;

create or replace function public.suite_create_transfer(
  p_project_id uuid, p_source_app text, p_target_app text, p_title text,
  p_bytes bigint, p_kind text default 'kvjob', p_metadata jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
  v_key text := 'suite-transfers/' || coalesce(p_project_id::text, 'own') || '/' || v_id || '.kvjob';
  v_expires timestamptz;
begin
  if auth.uid() is null or (
    p_project_id is not null and not coalesce(public.user_can_access_project(p_project_id, 'editor'), false)
  ) then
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

create or replace function public.suite_get_transfer(p_transfer_id uuid)
returns public.suite_transfers
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_transfer public.suite_transfers;
begin
  select * into v_transfer from public.suite_transfers
  where id = p_transfer_id and expires_at > now();
  if not found or auth.uid() is null then return null; end if;
  if v_transfer.project_id is null then
    if v_transfer.created_by <> auth.uid() then return null; end if;
  elsif not coalesce(public.user_can_access_project(v_transfer.project_id, 'viewer'), false) then
    return null;
  end if;
  return v_transfer;
end;
$$;
