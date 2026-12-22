-- KAL-982 (2026-12-22): Walkthru's Home list for about a quarter of the work.
-- Every Home opening asks for it, and it gave the same answer far too dearly:
--
-- 1. To leave out Nodes on deleted pages (#690) it read the walk's whole page
--    list again for each Node. It now reads each listed walk's page list once.
-- 2. As plain SQL it ran on one general plan, made without knowing the
--    arguments: 25 ms on a copy with 658 walks. As plpgsql that plans for the
--    real arguments it takes 8 ms. plan_cache_mode keeps it so: left alone,
--    Postgres goes back to the general plan after five calls.
--
-- Same rows, same counts, same people let in; no rows change. The shared suite
-- keeps Walkthru's tables in walkthru; local Walkthru uses public. A database
-- with neither skips this, and so does a list that was changed by hand (a
-- notice says so). The file can run twice.
do $kal_982_home$
declare
  target record;
  listed regprocedure;
  body text;
  definition text;
  old_filter constant text := $old$
      and not exists (
        select 1
        from walkthru.walkthroughs hw
        join walkthru.floors hf on hf.id = n.floor_id
        cross join lateral jsonb_array_elements(
          case when jsonb_typeof(hw.page_order) = 'array' then hw.page_order else '[]'::jsonb end
        ) hp(page)
        where hw.id = n.walkthrough_id
          and hp.page->>'hidden' = 'true'
          and lower(hp.page->>'floorId') = n.floor_id::text
          and hp.page->>'pageIndex' = n.page_index::text
          and lower(hp.page->>'assetId') = hf.active_asset_id::text
      )$old$;
  new_filter constant text := $new$
      and not exists (
        select 1
        from hidden_pages hp
        where hp.floor_id = n.floor_id
          and hp.walkthrough_id = n.walkthrough_id
          and hp.page_index = n.page_index::text
      )$new$;
  old_start constant text := $old$
  node_counts as ($old$;
  new_start constant text := $new$
  -- Each listed walk's deleted pages, for its plans' current files, read once.
  hidden_pages as materialized (
    select hw.id as walkthrough_id, hf.id as floor_id, hp.page->>'pageIndex' as page_index
    from visible_walkthroughs vw
    join walkthru.walkthroughs hw on hw.id = vw.id
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(hw.page_order) = 'array' then hw.page_order else '[]'::jsonb end
    ) hp(page)
    join walkthru.floors hf
      on hf.walkthrough_id = hw.id
     and hf.id::text = lower(hp.page->>'floorId')
     and hf.active_asset_id::text = lower(hp.page->>'assetId')
    where hp.page->>'hidden' = 'true'
  ),
  node_counts as ($new$;
begin
  for target in
    select main, helper from (values ('walkthru', 'walkthru_private'), ('public', 'private')) as places(main, helper)
  loop
    listed := to_regprocedure(format('%I.walkthrough_home_summary(integer,timestamptz,uuid)', target.helper));
    continue when listed is null;

    -- The texts below name schema walkthru; compare and write this one's name.
    select replace(p.prosrc, target.main || '.', 'walkthru.') into body from pg_proc p where p.oid = listed;
    continue when position('hidden_pages as materialized' in body) > 0;

    definition := pg_get_functiondef(listed);
    if position(old_filter in body) = 0
      or position(old_start in body) = 0
      or position(E'\n LANGUAGE sql\n' in definition) = 0
    then
      raise notice 'KAL-982 left schema % alone: walkthrough_home_summary reads differently', target.helper;
      continue;
    end if;

    body := replace(replace(body, old_filter, new_filter), old_start, new_start);
    -- CREATE OR REPLACE keeps the owner and the grants.
    definition := replace(definition, E'\n LANGUAGE sql\n',
      E'\n LANGUAGE plpgsql\n SET plan_cache_mode TO ''force_custom_plan''\n');
    definition := replace(definition, (select p.prosrc from pg_proc p where p.oid = listed),
      E'\n#variable_conflict use_column\nbegin\n  return query'
      || replace(body, 'walkthru.', target.main || '.')
      || E'end;\n');
    execute definition;
  end loop;
end;
$kal_982_home$;
