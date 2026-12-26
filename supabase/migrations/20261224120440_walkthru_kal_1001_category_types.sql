-- KAL-1001: a template's Category can hold Types (Camera: PTZ, Fisheye), as
-- Survey's Categories do. They sit on the Category's own row, in order, as
-- [{"id": "...", "name": "PTZ"}, ...].
--
-- Adds one column; changes no row. Who may read or change it follows
-- node_types' own rules. The shared suite keeps Walkthru's tables in walkthru;
-- local Walkthru uses public. The file can run twice.
do $kal_1001$
declare
  target_schema text;
begin
  perform set_config('lock_timeout', '5s', true);

  foreach target_schema in array array['walkthru', 'public'] loop
    if to_regclass(format('%I.node_types', target_schema)) is null then
      continue;
    end if;

    execute format($sql$
      alter table %1$I.node_types
        add column if not exists category_types jsonb not null default '[]'::jsonb
    $sql$, target_schema);

    if not exists (
      select 1 from pg_catalog.pg_constraint
      where conname = 'node_types_category_types_list'
        and conrelid = to_regclass(format('%I.node_types', target_schema))
    ) then
      execute format($sql$
        alter table %1$I.node_types
          add constraint node_types_category_types_list
          check (jsonb_typeof(category_types) = 'array' and pg_column_size(category_types) <= 65536)
      $sql$, target_schema);
    end if;

    execute format(
      'comment on column %I.node_types.category_types is %L',
      target_schema, 'The Types under this Category, in order: [{"id", "name"}].'
    );
  end loop;
end
$kal_1001$;

notify pgrst, 'reload schema';
