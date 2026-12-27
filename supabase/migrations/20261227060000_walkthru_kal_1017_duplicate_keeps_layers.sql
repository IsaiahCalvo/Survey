-- Walkthru (schema walkthru), KAL-1017: Duplicate left the walk's layers
-- behind. The copied marks still named their layer, but with no layer list in
-- the copy they all fell onto the Default layer: marks that were hidden in the
-- walk showed in its copy, and the layers' names and the PDF's opacity were
-- gone. The copy now takes the layer list too. Nothing is removed.
--
-- Production has schema walkthru (KAL-579), but this repo's migrations don't
-- build it, so a fresh local database skips this file instead of failing.
do $kal1017layers$
declare
  duplicate constant regprocedure :=
    to_regprocedure('walkthru_private.duplicate_walkthrough_internal(uuid,jsonb)');
  definition text;
  old_set constant text := $t$set name = v_name, address = v_source.address, status = v_source.status
  where id = v_new_id;$t$;
  new_set constant text := $t$set name = v_name, address = v_source.address, status = v_source.status,
      annotation_layers = v_source.annotation_layers
  where id = v_new_id;$t$;
begin
  if duplicate is null or not exists (
    select 1 from information_schema.columns
    where table_schema = 'walkthru' and table_name = 'walkthroughs' and column_name = 'annotation_layers'
  ) then
    raise notice 'KAL-1017 skipped: Walkthru''s Duplicate is not in this database';
    return;
  end if;
  set local lock_timeout = '5s';
  definition := pg_get_functiondef(duplicate);
  if strpos(definition, 'annotation_layers = v_source.annotation_layers') > 0 then
    return;
  end if;
  if strpos(definition, old_set) = 0 then
    -- Duplicate keeps working; only the layers stay behind.
    raise warning 'KAL-1017: unexpected duplicate_walkthrough_internal, layers are not copied';
    return;
  end if;
  execute replace(definition, old_set, new_set);
end
$kal1017layers$;
