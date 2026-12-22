-- KAL-979 (2026-12-22): Walkthru uploads failed with "canceling
-- statement due to statement timeout".
--
-- walkthru.get_walkthrough_storage_usage_bytes() runs before every plan, photo,
-- video and audio upload on a plan with a storage limit. It ran as the caller,
-- so row security checked every file of every Walkthru account (about 3 ms
-- each) before the "my own folder" filter: 3.9 s for 1,185 files, to add up 10.
-- The time grew with everyone's files and passed the 5 s statement limit.
--
-- It now runs as its owner and reads only the caller's own folder, by the
-- (bucket_id, name) index. The caller still sees one number, for their own
-- account: auth.uid() is the only input, and no uid adds up nothing.
--
-- A database without schema walkthru (Survey's local test stack) skips this
-- file. It can run twice.
do $walkthru_storage_usage$
begin
  if to_regprocedure('walkthru.get_walkthrough_storage_usage_bytes()') is null then
    raise notice 'Walkthru storage usage skipped: schema walkthru is not in this database';
    return;
  end if;

  execute $sql$
create or replace function walkthru.get_walkthrough_storage_usage_bytes()
returns bigint
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(
    sum(
      case
        when (o.metadata->>'size') ~ '^[0-9]+$' then (o.metadata->>'size')::bigint
        else 0
      end
    ),
    0
  )::bigint
  from storage.objects o
  where o.bucket_id = 'walkthrough-assets'
    -- Every name that starts with "<uid>/": "0" is the character after "/".
    and o.name collate "C" >= (select auth.uid())::text || '/'
    and o.name collate "C" < (select auth.uid())::text || '0';
$function$;
  $sql$;

  execute 'revoke all on function walkthru.get_walkthrough_storage_usage_bytes() from public, anon';
  execute 'grant execute on function walkthru.get_walkthrough_storage_usage_bytes() to authenticated, service_role';
end;
$walkthru_storage_usage$;
