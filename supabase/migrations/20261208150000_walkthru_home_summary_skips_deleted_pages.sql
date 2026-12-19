-- Same text as Walkthru supabase/migrations/20261208150000_home_summary_skips_deleted_pages.sql.
-- Walkthru #690: Home's Nodes count left in the Nodes on a page the walk
-- deleted. A deleted page stays in walkthroughs.page_order with "hidden": true
-- (Undo puts it back), and its Nodes stay too, so the count leaves out a Node
-- whose plan page is hidden for the plan's current file. The node list and the
-- Plot file already leave them out.
--
-- The shared suite keeps Walkthru's tables in walkthru; local Walkthru uses
-- public. Each copy of the RPC is edited in place, so its other columns, the
-- archive filter and the grants stay as they are. A copy whose node count reads
-- differently is left alone.
do $visible_nodes$
declare
  target record;
  summary_sql text;
  old_count text;
  new_count text;
begin
  for target in
    select schema_name
    from (values ('walkthru'), ('public')) as s(schema_name)
    where to_regclass(format('%I.walkthroughs', schema_name)) is not null
      and to_regclass(format('%I.nodes', schema_name)) is not null
      and to_regclass(format('%I.floors', schema_name)) is not null
      and to_regprocedure(format('%I.get_walkthrough_home_summary(integer,timestamptz,uuid)', schema_name)) is not null
      and exists (
        select 1 from information_schema.columns c
        where c.table_schema = s.schema_name
          and c.table_name = 'walkthroughs'
          and c.column_name = 'page_order'
      )
  loop
    summary_sql := pg_get_functiondef(
      format('%I.get_walkthrough_home_summary(integer,timestamptz,uuid)', target.schema_name)::regprocedure
    );
    if position('hidden_page_nodes' in summary_sql) > 0 then
      continue;
    end if;
    old_count := format(E'from %I.nodes n\n    join visible_walkthroughs vw on vw.id = n.walkthrough_id\n    where n.deleted_at is null\n', target.schema_name);
    if position(old_count in summary_sql) = 0 then
      raise notice 'get_walkthrough_home_summary in % reads nodes differently; left as it is', target.schema_name;
      continue;
    end if;
    new_count := old_count || format($fmt$      -- hidden_page_nodes: a Node on a page the walk deleted is not counted (#690).
      and not exists (
        select 1
        from %1$I.walkthroughs hw
        join %1$I.floors hf on hf.id = n.floor_id
        cross join lateral jsonb_array_elements(
          case when jsonb_typeof(hw.page_order) = 'array' then hw.page_order else '[]'::jsonb end
        ) hp(page)
        where hw.id = n.walkthrough_id
          and hp.page->>'hidden' = 'true'
          and lower(hp.page->>'floorId') = n.floor_id::text
          and hp.page->>'pageIndex' = n.page_index::text
          and lower(hp.page->>'assetId') = hf.active_asset_id::text
      )
$fmt$, target.schema_name);
    execute replace(summary_sql, old_count, new_count);
  end loop;
end
$visible_nodes$;
