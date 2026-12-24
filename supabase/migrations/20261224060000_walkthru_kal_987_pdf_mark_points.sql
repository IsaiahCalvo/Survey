-- KAL-987: Walkthru drags the points of a PDF's own line, polyline and polygon,
-- as Survey does. The mark's saved style holds them as x, y, x, y, each a part
-- (0 to 1) of the mark's own box.
-- Adds only. Every style that is valid today stays valid.
do $walkthru$
declare
  definition text;
  old_keys constant text := $t$'order','arrowheadStyle','startArrowheadStyle'))$t$;
  new_keys constant text := $t$'order','arrowheadStyle','startArrowheadStyle','points'))$t$;
  old_check constant text := $t$ and (not value ? 'locked' or $t$;
  points_check constant text := $t$ and (not value ? 'points' or case when jsonb_typeof(value->'points')='array' then jsonb_array_length(value->'points') between 4 and 1000 and jsonb_array_length(value->'points') % 2 = 0 and not exists(select 1 from jsonb_array_elements(value->'points') p where case when jsonb_typeof(p)='number' then (p#>>'{}')::numeric not between 0 and 1 else true end) else false end)
$t$;
begin
  if to_regclass('walkthru.floors') is null then
    return;
  end if;
  set local lock_timeout = '5s';

  definition := pg_get_functiondef('walkthru_private.valid_imported_annotation_style(jsonb)'::regprocedure);
  if strpos(definition, new_keys) > 0 then
    return;
  end if;
  if strpos(definition, old_keys) = 0 or strpos(definition, old_check) = 0 then
    raise exception 'Unexpected Walkthru imported annotation style validator';
  end if;
  execute replace(
    replace(definition, old_keys, new_keys),
    old_check,
    points_check || old_check
  );
end
$walkthru$;
