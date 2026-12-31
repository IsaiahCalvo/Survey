-- KAL-1082: New / Import lists the other apps' files of every Project at once.
-- It asked for each Project on its own (twice, in Plot), so an account with 81
-- Projects waited on 162 answers before the last file showed.
--
-- Both read only the Projects the caller can open, by the same rule as
-- suite_list_project_transfers and suite_list_project_assets, and give names
-- only: no previews and no storage keys. The file can run twice.
create or replace function public.suite_list_transfers(p_project_ids uuid[])
returns table (id uuid, project_id uuid, source_app text, target_app text, title text, metadata jsonb, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  with mine as materialized (
    select p.id from (select distinct unnest(p_project_ids) as id) p
    where auth.uid() is not null and coalesce(public.user_can_access_project(p.id, 'viewer'), false)
  )
  select t.id, t.project_id, t.source_app, t.target_app, t.title, t.metadata, t.created_at
  from public.suite_transfers t join mine on mine.id = t.project_id
  where t.status = 'ready' and t.expires_at > now()
  order by t.created_at desc, t.id;
$$;

-- plpgsql, since a database without Walkthru's tables has nothing to list.
create or replace function public.suite_list_walks(p_project_ids uuid[])
returns table (id uuid, project_id uuid, name text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or to_regclass('public.project_walkthroughs') is null or to_regclass('walkthru.walkthroughs') is null then
    return;
  end if;
  return query execute $walks$
    with mine as materialized (
      select p.id from (select distinct unnest($1) as id) p
      where coalesce(public.user_can_access_project(p.id, 'viewer'), false)
    )
    select w.id, pw.project_id, w.name::text
    from public.project_walkthroughs pw
    join mine on mine.id = pw.project_id
    join walkthru.walkthroughs w on w.id = pw.walkthrough_id
    where w.deleted_at is null and w.archived_at is null
    order by w.name, w.id, pw.project_id
  $walks$ using p_project_ids;
end;
$$;

revoke all on function public.suite_list_transfers(uuid[]), public.suite_list_walks(uuid[]) from public, anon;
grant execute on function public.suite_list_transfers(uuid[]), public.suite_list_walks(uuid[]) to authenticated;
