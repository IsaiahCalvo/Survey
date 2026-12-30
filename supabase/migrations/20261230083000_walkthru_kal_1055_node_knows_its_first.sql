-- Walkthru (schema walkthru), KAL-1055: a device copied in a walk keeps the
-- shared id of the one it was made from, and each app tells such copies apart by
-- the node's own id. In a duplicated walk those ids were all new, so sending it
-- to Survey or Plot brought the copied devices in a second time. Duplicate now
-- keeps `copied_from` on each node (the first one, also in a copy of a copy),
-- and makes the nodes in the order the first ones were made, which says which of
-- them is the original. Nodes that are here stay as they are.
--
-- Production has schema walkthru (KAL-579), but this repo's migrations don't
-- build it, so a fresh local database skips this file instead of failing. A
-- function other than the one of 20261230063000 is left as it is.
do $kal1055node$
declare
  v_function regprocedure := to_regprocedure('walkthru_private.duplicate_walkthrough_internal(uuid,jsonb)');
  v_print text;
  v_old text;
  v_new text;
begin
  set local lock_timeout = '5s';
  if v_function is null or to_regclass('walkthru.nodes') is null then
    raise notice 'KAL-1055 nodes skipped: Walkthru''s Duplicate is not in this database';
    return;
  end if;
  select md5(regexp_replace(prosrc, '\n[ \t]*--[^\n]*', '', 'g')), pg_get_functiondef(oid) into v_print, v_old from pg_proc where oid = v_function;
  if v_print = '40b5c44ab2db2123c0d1e00caaa11e98' then
    raise notice 'KAL-1055 nodes: already done';
    return;
  elsif v_print <> '4c59fef98ea151f33f80ae9192512420' then
    raise warning 'KAL-1055 nodes: unexpected walkthru_private.duplicate_walkthrough_internal, left as it is';
    return;
  end if;
  alter table walkthru.nodes add column if not exists copied_from uuid;
  comment on column walkthru.nodes.copied_from is 'The node this one is a copy of, in the walk that was duplicated (KAL-1055).';
  v_new := replace(v_old,
    'select n, row_number() over (order by n.updated_at, n.id) as place',
    'select n, row_number() over (order by n.updated_at, n.id) as place, row_number() over (order by n.created_at, n.id) as made');
  v_new := replace(v_new,
    $was$    'created_during_recording_id', null,
    'created_at', v_stamp + s.place * interval '1 microsecond',
    'updated_at', v_stamp + s.place * interval '1 microsecond')) r
  order by s.place;
  get diagnostics v_count$was$,
    $now$    'created_during_recording_id', null, 'copied_from', coalesce((s.n).copied_from, (s.n).id),
    'created_at', v_stamp + s.made * interval '1 microsecond',
    'updated_at', v_stamp + s.place * interval '1 microsecond')) r
  order by s.place;
  get diagnostics v_count$now$);
  execute v_new;
end
$kal1055node$;
