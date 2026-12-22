-- KAL-980: open one plan file or its first-page picture with one call.
--
-- Walkthru's server made four calls for every thumbnail on Home (find the row,
-- have Storage sign it, ask whether the R2 copy is current, reserve the read),
-- 190 of the 210 calls a first visit to Home made. This answers all four at
-- once. It says yes only to a row the caller may read, which is the same rule
-- Storage's own policy applies to that row's file. When the copy is missing,
-- stale or over the free allowance it says "not ready", and the server goes
-- the old way.
--
-- The shared suite keeps Walkthru's tables in walkthru; local Walkthru uses
-- public. A database with neither skips this. The file can run twice.
do $kal_980$
declare
  target record;
  open_sql constant text := $sql$
create or replace function walkthru_private.open_floor_file(p_asset_id uuid, p_first_page boolean default false)
returns table (storage_path text, original_filename text, format text, ready boolean)
language plpgsql volatile security definer set search_path = '' as $function$
declare
  v_asset record;
begin
  if auth.uid() is null or p_asset_id is null then return; end if;
  if p_first_page then
    select a.walkthrough_id, a.storage_path, a.original_filename, a.format into v_asset
      from walkthru.floor_assets a
     where a.source_asset_id = p_asset_id and a.kind = 'raster' and a.format = 'jpeg'
       and a.original_filename = 'first-page.jpg' and a.deleted_at is null
     limit 1;
  else
    select a.walkthrough_id, a.storage_path, a.original_filename, a.format into v_asset
      from walkthru.floor_assets a
     where a.id = p_asset_id and a.deleted_at is null;
  end if;
  if not found or not walkthru_private.current_user_can_read_walkthrough(v_asset.walkthrough_id) then
    return;
  end if;

  storage_path := v_asset.storage_path;
  original_filename := v_asset.original_filename;
  format := v_asset.format;
  -- Two reads at most: the server asks R2 for a header, then for the bytes.
  ready := coalesce((select s.copy_ready from walkthru.r2_read_status(array[v_asset.storage_path]) s), false)
    and walkthru.r2_reserve(0, 2);
  return next;
end;
$function$;
revoke all on function walkthru_private.open_floor_file(uuid, boolean) from public;
grant execute on function walkthru_private.open_floor_file(uuid, boolean) to authenticated;

create or replace function walkthru.open_floor_file(p_asset_id uuid, p_first_page boolean default false)
returns table (storage_path text, original_filename text, format text, ready boolean)
language sql volatile set search_path = '' as $function$
  select * from walkthru_private.open_floor_file(p_asset_id, p_first_page);
$function$;
revoke all on function walkthru.open_floor_file(uuid, boolean) from public, anon;
grant execute on function walkthru.open_floor_file(uuid, boolean) to authenticated;
$sql$;
begin
  for target in
    select main, helper
    from (values ('walkthru', 'walkthru_private'), ('public', 'private')) as s(main, helper)
    where to_regclass(format('%I.floor_assets', main)) is not null
      and to_regprocedure(format('%I.current_user_can_read_walkthrough(uuid)', helper)) is not null
      and to_regprocedure(format('%I.r2_read_status(text[])', main)) is not null
      and to_regprocedure(format('%I.r2_reserve(bigint,bigint)', main)) is not null
  loop
    execute replace(replace(open_sql, 'walkthru_private.', target.helper || '.'), 'walkthru.', target.main || '.');
  end loop;
end
$kal_980$;
