-- KAL-925: Delete account and Download my data cover the whole suite.
--
-- Survey, Walkthru and Plot share this database and its auth.users. Three
-- things kept Survey's delete-account from finishing, and its export from
-- holding the person's Walkthru work:
--
-- 1. Usage metrics for a person being deleted (#2469). Deleting the auth user
--    cascades to their projects and documents, whose delete triggers
--    (record_project_metric, record_document_metric) call record_usage_metric
--    for that same person. usage_metrics.user_id references auth.users, which
--    no longer has the row, so the whole Auth delete failed with 23503. The
--    edge function worked around it by deleting projects first, but any other
--    Auth delete (Walkthru's own Delete this account, the dashboard, GoTrue
--    admin) still failed for anyone with a Survey project. A metric about a
--    person who no longer exists has nowhere to go, so it is now skipped.
--
-- 2. Walkthru's delete guard (#2491). Walkthru's BEFORE DELETE trigger on
--    auth.users (walkthru_private.prepare_supabase_auth_user_delete_cascade)
--    refuses to delete anyone who owns a walk or belongs to a Walkthru
--    organization unless walkthru.prepare_account_deletion ran first: that
--    hands shared organizations, and the walks and files in them, to the next
--    member, and queues the person's own walks for file cleanup. Survey never
--    called it, so for a Walkthru user the Auth delete failed after Survey had
--    already removed the rows and files. account_deletion_prepare_suite calls
--    it when the guard would ask for it (and does nothing on a database
--    without Walkthru's schema, such as a fresh test stack).
--
-- 3. Files Walkthru handed to someone else. account_deletion_storage_objects
--    names everything under <uid>/ in every bucket, which includes walk files
--    in organizations that preparation just handed to another member. The
--    _suite version leaves out any object whose Walkthru storage ledger entry
--    now belongs to someone else.
--
-- 4. Download my data (#2471): account_export_walkthru_rows returns every
--    Walkthru row the person owns (the walkthru tables with an owner_id that
--    references auth.users, the same set Walkthru's own deletion walks), plus
--    their Walkthru profile, minus sign-in tokens.
--
-- Additive only: no table, column or row is changed or dropped.

-- 1 ---------------------------------------------------------------------------
create or replace function public.record_usage_metric(
  p_user_id uuid,
  p_metric_name character varying,
  p_metric_value bigint,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  metric_id uuid;
begin
  -- The person's auth row is being deleted (their projects and documents go
  -- with it): skip the metric, or usage_metrics_user_id_fkey fails the delete.
  if p_user_id is not null
     and not exists (select 1 from auth.users u where u.id = p_user_id) then
    return null;
  end if;

  insert into usage_metrics (user_id, metric_name, metric_value, metadata)
  values (p_user_id, p_metric_name, p_metric_value, p_metadata)
  returning id into metric_id;

  return metric_id;
end;
$$;

revoke execute on function public.record_usage_metric(uuid, character varying, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.record_usage_metric(uuid, character varying, bigint, jsonb) to service_role;

-- 2 ---------------------------------------------------------------------------
create or replace function public.account_deletion_prepare_suite(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  needs_prepare boolean := true;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required';
  end if;

  if to_regprocedure('walkthru.prepare_account_deletion(uuid)') is null then
    return;
  end if;

  -- Walkthru's guard only stops people with Walkthru data; leave everyone
  -- else's Walkthru tables untouched.
  if to_regprocedure('walkthru_private.skip_delete_cascade_for_non_walkthru_user(uuid)') is not null then
    execute 'select walkthru_private.skip_delete_cascade_for_non_walkthru_user($1)'
      into needs_prepare using target_user_id;
    needs_prepare := not coalesce(needs_prepare, false);
  end if;

  if needs_prepare then
    -- Returns the person's files; Survey's own list already names them.
    execute 'select count(*) from walkthru.prepare_account_deletion($1)' using target_user_id;
  end if;
end;
$$;

revoke all on function public.account_deletion_prepare_suite(uuid) from public, anon, authenticated;
grant execute on function public.account_deletion_prepare_suite(uuid) to service_role;

-- 3 ---------------------------------------------------------------------------
create or replace function public.account_deletion_storage_objects_suite(target_user_id uuid)
returns table (bucket_id text, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required';
  end if;

  if to_regclass('walkthru.walkthrough_storage_ledger') is null then
    return query
      select o.bucket_id, o.name
      from public.account_deletion_storage_objects(target_user_id) o
      order by o.bucket_id, o.name;
    return;
  end if;

  return query execute
    'select o.bucket_id, o.name
       from public.account_deletion_storage_objects($1) o
      where not exists (
        select 1 from walkthru.walkthrough_storage_ledger l
         where l.bucket_id = o.bucket_id
           and l.object_name = o.name
           and l.owner_id is distinct from $1
      )
      order by o.bucket_id, o.name'
    using target_user_id;
end;
$$;

revoke all on function public.account_deletion_storage_objects_suite(uuid) from public, anon, authenticated;
grant execute on function public.account_deletion_storage_objects_suite(uuid) to service_role;

-- 4 ---------------------------------------------------------------------------
create or replace function public.account_export_walkthru_rows(target_user_id uuid)
returns table (table_name text, row_data jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owned record;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required';
  end if;

  if to_regclass('walkthru.profiles') is not null then
    return query execute
      'select ''profiles''::text, to_jsonb(p) from walkthru.profiles p where p.id = $1'
      using target_user_id;
  end if;

  for owned in
    select relation.relname as table_name
      from pg_catalog.pg_constraint c
      join pg_catalog.pg_class relation on relation.oid = c.conrelid
      join pg_catalog.pg_namespace namespace on namespace.oid = relation.relnamespace
      join pg_catalog.pg_attribute owner_column
        on owner_column.attrelid = c.conrelid and owner_column.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid = 'auth.users'::regclass
       and array_length(c.conkey, 1) = 1
       and owner_column.attname = 'owner_id'
       and namespace.nspname = 'walkthru'
       and relation.relkind in ('r', 'p')
     order by relation.relname
  loop
    -- Share-link tokens open a walk for anyone holding them; the rest of the
    -- row (which walk, when, views) comes along.
    return query execute format(
      'select %L::text, to_jsonb(t) - ''token'' - ''token_hash'' - ''token_prefix''
         from walkthru.%I t
        where t.owner_id = $1
        order by to_jsonb(t) ->> ''id''',
      owned.table_name, owned.table_name
    ) using target_user_id;
  end loop;
end;
$$;

revoke all on function public.account_export_walkthru_rows(uuid) from public, anon, authenticated;
grant execute on function public.account_export_walkthru_rows(uuid) to service_role;
