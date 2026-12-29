-- Walkthru (schema walkthru), KAL-1048: marks, Nodes, notes and Categories
-- that were saved in one go all got one and the same time. They are read in
-- the order of that time, then by id, so the order came out by chance: a
-- pasted, duplicated or imported group, a duplicated page and a duplicated
-- walk could show a filled shape over the words that lay on top of it, and a
-- Node's notes mixed up. Each row now gets its own time, a millionth of a
-- second after the one before, in the order it had. Nothing saved changes.
--
-- Production has schema walkthru (KAL-579), but this repo's migrations don't
-- build it, so a fresh local database skips this file instead of failing.
do $kal1048order$
declare
  v_edit record;
  v_function regprocedure;
  v_definition text;
begin
  set local lock_timeout = '5s';
  for v_edit in
    select * from (values
      ('walkthru_private.mutate_saved_annotations_internal(uuid,uuid,jsonb)',
       'jsonb_array_length(v_metadata) * interval',
       array[
         [$t$          v_operation -> 'stroke',
          (v_operation ->> 'annotationId')::uuid,
          1,
          v_now,
$t$, $t$          v_operation -> 'stroke',
          (v_operation ->> 'annotationId')::uuid,
          1,
          v_now + jsonb_array_length(v_metadata) * interval '1 microsecond',
$t$]
       ]),
      ('walkthru_private.copy_walkthrough_pages_internal(uuid,integer,jsonb,jsonb)',
       'v_count*interval',
       array[
         [$t$n.page_index=v_source and n.deleted_at is null for share loop$t$,
          $t$n.page_index=v_source and n.deleted_at is null order by n.updated_at,n.id for share loop$t$],
         [$t$'page_index',v_target,'created_at',v_now,'updated_at',v_now,'created_during_recording_id',null$t$,
          $t$'page_index',v_target,'created_at',v_now+v_count*interval '1 microsecond','updated_at',v_now+v_count*interval '1 microsecond','created_during_recording_id',null$t$],
         [$t$v_map ? n.node_id::text and n.deleted_at is null for share loop$t$,
          $t$v_map ? n.node_id::text and n.deleted_at is null order by n.updated_at,n.id for share loop$t$],
         [$t$'drawing_path',v_path,'created_at',v_now,'updated_at',v_now$t$,
          $t$'drawing_path',v_path,'created_at',v_now+v_count*interval '1 microsecond','updated_at',v_now+v_count*interval '1 microsecond'$t$],
         [$t$a.page_index=v_source and a.deleted_at is null for share loop$t$,
          $t$a.page_index=v_source and a.deleted_at is null order by a.created_at,a.id for share loop$t$],
         [$t$'version',1,'page_index',v_target,'created_at',v_now,'updated_at',v_now))).*;$t$,
          $t$'version',1,'page_index',v_target,'created_at',v_now+v_count*interval '1 microsecond','updated_at',v_now+v_count*interval '1 microsecond'))).*;$t$]
       ]),
      ('walkthru_private.duplicate_walkthrough_internal(uuid,jsonb)',
       'v_stamp timestamptz',
       array[
         [$t$  v_now timestamptz := statement_timestamp();
$t$, $t$  v_now timestamptz := statement_timestamp();
  v_stamp timestamptz := statement_timestamp();
$t$],
         [$t$    where t.walkthrough_id = p_source_walkthrough_id and t.deleted_at is null
  loop
$t$, $t$    where t.walkthrough_id = p_source_walkthrough_id and t.deleted_at is null
    order by t.created_at, t.id
  loop
    v_stamp := v_stamp + interval '1 microsecond';
$t$],
         [$t$'icon_storage_path', v_path,
      'created_at', v_now, 'updated_at', v_now$t$, $t$'icon_storage_path', v_path,
      'created_at', v_stamp, 'updated_at', v_stamp$t$],
         [$t$    where n.walkthrough_id = p_source_walkthrough_id and f.deleted_at is null
      and n.deleted_at is null
  loop
$t$, $t$    where n.walkthrough_id = p_source_walkthrough_id and f.deleted_at is null
      and n.deleted_at is null
    order by n.updated_at, n.id
  loop
    v_stamp := v_stamp + interval '1 microsecond';
$t$],
         [$t$      'client_id', gen_random_uuid(), 'version', 1,
      'created_during_recording_id', null,
      'created_at', v_now, 'updated_at', v_now$t$, $t$      'client_id', gen_random_uuid(), 'version', 1,
      'created_during_recording_id', null,
      'created_at', v_stamp, 'updated_at', v_stamp$t$],
         [$t$               and (n.floor_id is null or v_floors ? n.floor_id::text)))
  loop
$t$, $t$               and (n.floor_id is null or v_floors ? n.floor_id::text)))
    order by n.updated_at, n.id
  loop
    v_stamp := v_stamp + interval '1 microsecond';
$t$],
         [$t$      'drawing_path', v_path, 'created_during_recording_id', null,
      'created_at', v_now, 'updated_at', v_now$t$, $t$      'drawing_path', v_path, 'created_during_recording_id', null,
      'created_at', v_stamp, 'updated_at', v_stamp$t$],
         [$t$    where a.walkthrough_id = p_source_walkthrough_id and a.deleted_at is null
      and v_floors ? a.floor_id::text
  loop
$t$, $t$    where a.walkthrough_id = p_source_walkthrough_id and a.deleted_at is null
      and v_floors ? a.floor_id::text
    order by a.created_at, a.id
  loop
    v_stamp := v_stamp + interval '1 microsecond';
$t$],
         [$t$      'floor_id', v_floors ->> v_annotation.floor_id::text,
      'client_id', gen_random_uuid(), 'version', 1,
      'created_at', v_now, 'updated_at', v_now$t$, $t$      'floor_id', v_floors ->> v_annotation.floor_id::text,
      'client_id', gen_random_uuid(), 'version', 1,
      'created_at', v_stamp, 'updated_at', v_stamp$t$]
       ])
    ) as edits(signature, done, swaps)
  loop
    v_function := to_regprocedure(v_edit.signature);
    if v_function is null then
      raise notice 'KAL-1048 skipped: % is not in this database', v_edit.signature;
      continue;
    end if;
    v_definition := pg_get_functiondef(v_function);
    continue when strpos(v_definition, v_edit.done) > 0;
    for i in 1 .. array_length(v_edit.swaps, 1) loop
      if (length(v_definition) - length(replace(v_definition, v_edit.swaps[i][1], '')))
          <> length(v_edit.swaps[i][1]) then
        -- The function keeps working as it did; only the order stays by chance.
        raise warning 'KAL-1048: unexpected % (part %), its order is not kept', v_edit.signature, i;
        v_definition := null;
        exit;
      end if;
      v_definition := replace(v_definition, v_edit.swaps[i][1], v_edit.swaps[i][2]);
    end loop;
    if v_definition is not null then execute v_definition; end if;
  end loop;
end
$kal1048order$;
