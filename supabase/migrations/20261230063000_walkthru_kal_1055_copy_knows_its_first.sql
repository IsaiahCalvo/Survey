-- Walkthru (schema walkthru), KAL-1055: a walk duplicated for a second visit and
-- sent to the same Survey Project brought its photos and drawn marks in a second
-- time, for nothing in the copy said what each one is a copy of. Duplicate now
-- keeps it: `copied_from` on the walk, each drawing and each mark (the first one, also in
-- a copy of a copy), `job:<photo id>` on each photo, as one from a job file has,
-- and on each drawing the page of the job file it was made from. Nodes kept
-- their shared id already. Walks and marks that are here stay as they are.
--
-- Production has schema walkthru (KAL-579), but this repo's migrations don't
-- build it, so a fresh local database skips this file instead of failing. A
-- function other than the one this was written for is left as it is.
do $kal1055copy$
declare
  v_function regprocedure := to_regprocedure('walkthru_private.duplicate_walkthrough_internal(uuid,jsonb)');
  v_print text;
begin
  set local lock_timeout = '5s';
  if v_function is null or to_regclass('walkthru.annotations') is null or to_regclass('walkthru.floors') is null or to_regclass('walkthru.walkthroughs') is null then
    raise notice 'KAL-1055 skipped: Walkthru''s Duplicate is not in this database';
    return;
  end if;
  select md5(regexp_replace(prosrc, '\n[ \t]*--[^\n]*', '', 'g')) into v_print from pg_proc where oid = v_function;
  if v_print = '4c59fef98ea151f33f80ae9192512420' then
    raise notice 'KAL-1055: already done';
    return;
  elsif v_print <> 'd8bc83aece4aa89f537b84331b5c1a81' then
    raise warning 'KAL-1055: unexpected walkthru_private.duplicate_walkthrough_internal, left as it is';
    return;
  end if;
  alter table walkthru.walkthroughs add column if not exists copied_from uuid;
  alter table walkthru.floors add column if not exists copied_from uuid;
  alter table walkthru.annotations add column if not exists copied_from uuid;
  comment on column walkthru.walkthroughs.copied_from is 'The walk this one was duplicated from (KAL-1055).';
  comment on column walkthru.floors.copied_from is 'The drawing this one is a copy of, in the walk that was duplicated (KAL-1055).';
  comment on column walkthru.annotations.copied_from is 'The mark this one is a copy of, in the walk that was duplicated (KAL-1055).';
  execute $walk_copy$
CREATE OR REPLACE FUNCTION walkthru_private.duplicate_walkthrough_internal(p_source_walkthrough_id uuid, p_plan jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := statement_timestamp();
  v_stamp timestamptz := statement_timestamp();
  v_source walkthru.walkthroughs%rowtype;
  v_new_id uuid;
  v_name text;
  v_prefix text;
  v_floors jsonb;
  v_assets jsonb;
  v_nodes jsonb;
  v_media jsonb;
  v_types jsonb;
  v_blobs jsonb;
  v_note_map jsonb := '{}'::jsonb;
  v_order jsonb;
  v_floor walkthru.floors%rowtype;
  v_asset walkthru.floor_assets%rowtype;
  v_type walkthru.node_types%rowtype;
  v_note walkthru.notes%rowtype;
  v_link walkthru.note_links%rowtype;
  v_edit walkthru.imported_pdf_annotation_edits%rowtype;
  v_place walkthru.page_locations%rowtype;
  v_attestation walkthru_private.pdf_first_page_preview_attestations%rowtype;
  v_pair record;
  v_text text;
  v_path text;
  v_id uuid;
  v_count bigint;
  v_object storage.objects%rowtype;
  v_old_object storage.objects%rowtype;
begin
  if v_actor is null
     or not walkthru_private.current_user_can_read_walkthrough(p_source_walkthrough_id) then
    raise exception using errcode = '42501', message = 'Walkthrough not found.';
  end if;
  if p_plan is null or jsonb_typeof(p_plan) is distinct from 'object'
     or pg_column_size(p_plan) > 4194304 then
    raise exception using errcode = '22023', message = 'Invalid duplicate plan.';
  end if;

  v_floors := p_plan -> 'floors';
  v_assets := p_plan -> 'assets';
  v_nodes := p_plan -> 'nodes';
  v_media := p_plan -> 'media';
  v_types := p_plan -> 'nodeTypes';
  v_blobs := p_plan -> 'blobs';
  if jsonb_typeof(v_floors) is distinct from 'object'
     or jsonb_typeof(v_assets) is distinct from 'object'
     or jsonb_typeof(v_nodes) is distinct from 'object'
     or jsonb_typeof(v_media) is distinct from 'object'
     or jsonb_typeof(v_types) is distinct from 'object'
     or jsonb_typeof(v_blobs) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'Invalid duplicate plan.';
  end if;

  begin
    v_new_id := (p_plan ->> 'walkthroughId')::uuid;
  exception when others then
    v_new_id := null;
  end;
  v_name := btrim(coalesce(p_plan ->> 'name', ''));
  if v_new_id is null or v_new_id = p_source_walkthrough_id
     or v_name = '' or char_length(v_name) > 200 or v_name ~ '[\x00-\x1f]' then
    raise exception using errcode = '22023', message = 'Invalid duplicate plan.';
  end if;
  v_prefix := v_actor::text || '/walkthroughs/' || v_new_id::text || '/';

  select * into v_source
  from walkthru.walkthroughs w
  where w.id = p_source_walkthrough_id and w.deleted_at is null
  for share;
  if not found then
    raise exception using errcode = '42501', message = 'Walkthrough not found.';
  end if;
  if exists (
    select 1 from walkthru_private.walkthrough_upload_scaffolds s
    where s.walkthrough_id = p_source_walkthrough_id and s.status = 'pending'
  ) or exists (
    select 1 from walkthru_private.existing_floor_upload_scaffolds s
    where s.walkthrough_id = p_source_walkthrough_id and s.status = 'pending'
  ) then
    raise exception using errcode = 'PT409', message = 'A drawing is still uploading.';
  end if;

  -- The server made the new walkthrough as an empty shell first, through the
  -- caller's own access (so Storage can file the copied objects under it).
  -- Only that fresh, empty shell can be filled.
  perform 1 from walkthru.walkthroughs w
  where w.id = v_new_id and w.owner_id = v_actor and w.deleted_at is null
    and w.page_order = '[]'::jsonb and w.created_at > now() - interval '15 minutes'
  for update;
  if not found
     or exists (select 1 from walkthru.floors f where f.walkthrough_id = v_new_id)
     or exists (select 1 from walkthru.nodes n where n.walkthrough_id = v_new_id)
     or exists (select 1 from walkthru.notes n where n.walkthrough_id = v_new_id)
     or exists (select 1 from walkthru.annotations a where a.walkthrough_id = v_new_id)
     or exists (select 1 from walkthru.node_types t where t.walkthrough_id = v_new_id) then
    raise exception using errcode = '22023', message = 'Invalid duplicate plan.';
  end if;

  -- Every map must match the live rows exactly.
  if (select count(*) from jsonb_object_keys(v_floors)) <> (
       select count(*) from walkthru.floors f
       where f.walkthrough_id = p_source_walkthrough_id and f.deleted_at is null)
     or (select count(*) from jsonb_object_keys(v_assets)) <> (
       select count(*) from walkthru.floor_assets a
       join walkthru.floors f on f.id = a.floor_id
       where f.walkthrough_id = p_source_walkthrough_id and f.deleted_at is null
         and a.deleted_at is null
         and (a.id = f.active_asset_id
              or (a.source_asset_id = f.active_asset_id
                  and a.kind = 'raster' and a.format = 'jpeg'
                  and a.original_filename = 'first-page.jpg')))
     or (select count(*) from jsonb_object_keys(v_nodes)) <> (
       select count(*) from walkthru.nodes n
       join walkthru.floors f on f.id = n.floor_id
       where n.walkthrough_id = p_source_walkthrough_id and f.deleted_at is null
         and n.deleted_at is null)
     or (select count(*) from jsonb_object_keys(v_media)) <> (
       select count(*) from walkthru.media_assets m
       where m.walkthrough_id = p_source_walkthrough_id and m.deleted_at is null
         and v_nodes ? m.node_id::text)
     or (select count(*) from jsonb_object_keys(v_types)) <> (
       select count(*) from walkthru.node_types t
       where t.walkthrough_id = p_source_walkthrough_id and t.deleted_at is null) then
    raise exception using errcode = 'PT409', message = 'The walkthrough changed while copying.';
  end if;

  -- Every copied file must be a new object in the new walkthrough's folder,
  -- the same size as the one it came from.
  for v_pair in select key, value from jsonb_each_text(v_blobs) loop
    if not starts_with(v_pair.value, v_prefix) or length(v_pair.value) > 1024
       or v_pair.value like '%..%' then
      raise exception using errcode = '22023', message = 'Invalid duplicate plan.';
    end if;
    select * into v_old_object from storage.objects o
    where o.bucket_id = 'walkthrough-assets' and o.name = v_pair.key;
    select * into v_object from storage.objects o
    where o.bucket_id = 'walkthrough-assets' and o.name = v_pair.value
    for share;
    if v_old_object.id is null or v_object.id is null
       or (v_object.metadata ->> 'size') is distinct from (v_old_object.metadata ->> 'size') then
      raise exception using errcode = 'PT409', message = 'A copied file is missing.';
    end if;
    v_old_object := null;
    v_object := null;
  end loop;

  update walkthru.walkthroughs
  set name = v_name, address = v_source.address, status = v_source.status,
      annotation_layers = v_source.annotation_layers,
      copied_from = coalesce(v_source.copied_from, v_source.id)
  where id = v_new_id;

  for v_type in
    select * from walkthru.node_types t
    where t.walkthrough_id = p_source_walkthrough_id and t.deleted_at is null
    order by t.created_at, t.id
  loop
    v_stamp := v_stamp + interval '1 microsecond';
    v_id := (v_types ->> v_type.id::text)::uuid;
    v_path := case when v_type.icon_storage_path is null then null
                   else v_blobs ->> v_type.icon_storage_path end;
    if v_id is null or (v_type.icon_storage_path is not null and v_path is null) then
      raise exception using errcode = 'PT409', message = 'The walkthrough changed while copying.';
    end if;
    insert into walkthru.node_types
    select (jsonb_populate_record(null::walkthru.node_types, to_jsonb(v_type) || jsonb_build_object(
      'id', v_id, 'owner_id', v_actor, 'walkthrough_id', v_new_id,
      'client_id', gen_random_uuid(), 'version', 1, 'icon_storage_path', v_path,
      'created_at', v_stamp, 'updated_at', v_stamp))).*;
  end loop;

  for v_floor in
    select * from walkthru.floors f
    where f.walkthrough_id = p_source_walkthrough_id and f.deleted_at is null
  loop
    v_id := (v_floors ->> v_floor.id::text)::uuid;
    if v_id is null then
      raise exception using errcode = 'PT409', message = 'The walkthrough changed while copying.';
    end if;
    insert into walkthru.floors
    select (jsonb_populate_record(null::walkthru.floors, to_jsonb(v_floor) || jsonb_build_object(
      'id', v_id, 'owner_id', v_actor, 'walkthrough_id', v_new_id,
      -- Which page of a job file the plan was made from (brought-media.ts).
      'client_id', case when starts_with(v_floor.client_id, 'job-page:') then v_floor.client_id
                        else gen_random_uuid()::text end, 'version', 1,
      'copied_from', coalesce(v_floor.copied_from, v_floor.id),
      'active_asset_id', v_assets -> v_floor.active_asset_id::text ->> 'id',
      'created_at', v_now, 'updated_at', v_now))).*;
  end loop;

  -- Drawings before their previews, so each preview finds its new PDF.
  for v_asset in
    select a.* from walkthru.floor_assets a
    join walkthru.floors f on f.id = a.floor_id
    where f.walkthrough_id = p_source_walkthrough_id and f.deleted_at is null
      and a.deleted_at is null
      and (a.id = f.active_asset_id
           or (a.source_asset_id = f.active_asset_id
               and a.kind = 'raster' and a.format = 'jpeg'
               and a.original_filename = 'first-page.jpg'))
    order by (a.source_asset_id is not null), a.id
  loop
    v_id := (v_assets -> v_asset.id::text ->> 'id')::uuid;
    v_path := v_assets -> v_asset.id::text ->> 'path';
    if v_id is null or v_path is null
       or v_blobs ->> v_asset.storage_path is distinct from v_path then
      raise exception using errcode = 'PT409', message = 'The walkthrough changed while copying.';
    end if;
    insert into walkthru.floor_assets
    select (jsonb_populate_record(null::walkthru.floor_assets, to_jsonb(v_asset) || jsonb_build_object(
      'id', v_id, 'owner_id', v_actor, 'walkthrough_id', v_new_id,
      'floor_id', v_floors ->> v_asset.floor_id::text,
      'client_id', gen_random_uuid(), 'version', 1, 'storage_path', v_path,
      'source_asset_id', case when v_asset.source_asset_id is null then null
                              else v_assets -> v_asset.source_asset_id::text ->> 'id' end,
      'created_at', v_now, 'updated_at', v_now))).*;

    -- The preview's bytes are the source's bytes (same size, checked above),
    -- so its attestation carries over, bound to the new object.
    if v_asset.source_asset_id is not null then
      select * into v_attestation
      from walkthru_private.pdf_first_page_preview_attestations x
      where x.preview_asset_id = v_asset.id;
      if found and walkthru_private.pdf_first_page_preview_is_attested(v_asset.id, v_asset.storage_path) then
        select * into v_object from storage.objects o
        where o.bucket_id = 'walkthrough-assets' and o.name = v_path;
        insert into walkthru_private.pdf_first_page_preview_attestations (
          preview_asset_id, source_asset_id, storage_path, storage_object_id,
          storage_updated_at, storage_metadata, width, height, byte_size, sha256,
          validated_at
        ) values (
          v_id, (v_assets -> v_asset.source_asset_id::text ->> 'id')::uuid, v_path,
          v_object.id, v_object.updated_at, v_object.metadata,
          v_attestation.width, v_attestation.height, v_attestation.byte_size,
          v_attestation.sha256, v_now
        );
      end if;
      v_attestation := null;
      v_object := null;
    end if;
  end loop;

  if exists (
    select 1 from walkthru.nodes n
    join walkthru.floors f on f.id = n.floor_id
    where n.walkthrough_id = p_source_walkthrough_id and f.deleted_at is null
      and n.deleted_at is null and (v_nodes ->> n.id::text) is null
  ) then
    raise exception using errcode = 'PT409', message = 'The walkthrough changed while copying.';
  end if;
  -- One insert for all of them: a loop took over 8 seconds on a very big walk,
  -- where the database stops a call (KAL-1048).
  -- suite_device_id is kept as it is, so the copy is the same real device.
  insert into walkthru.nodes
  select r.*
  from (
    select n, row_number() over (order by n.updated_at, n.id) as place
    from walkthru.nodes n
    join walkthru.floors f on f.id = n.floor_id
    where n.walkthrough_id = p_source_walkthrough_id and f.deleted_at is null
      and n.deleted_at is null
  ) s
  cross join lateral jsonb_populate_record(null::walkthru.nodes, to_jsonb(s.n) || jsonb_build_object(
    'id', v_nodes ->> (s.n).id::text, 'owner_id', v_actor, 'walkthrough_id', v_new_id,
    'floor_id', v_floors ->> (s.n).floor_id::text,
    'node_type_id', coalesce(v_types ->> (s.n).node_type_id::text, (s.n).node_type_id::text),
    'client_id', gen_random_uuid(), 'version', 1,
    'created_during_recording_id', null,
    'created_at', v_stamp + s.place * interval '1 microsecond',
    'updated_at', v_stamp + s.place * interval '1 microsecond')) r
  order by s.place;
  get diagnostics v_count = row_count;
  v_stamp := v_stamp + v_count * interval '1 microsecond';

  if exists (
    select 1 from walkthru.media_assets m
    where m.walkthrough_id = p_source_walkthrough_id and m.deleted_at is null
      and v_nodes ? m.node_id::text
      and ((v_media -> m.id::text ->> 'id') is null
           or (v_media -> m.id::text ->> 'path') is null
           or v_blobs ->> m.storage_path is distinct from v_media -> m.id::text ->> 'path')
  ) then
    raise exception using errcode = 'PT409', message = 'The walkthrough changed while copying.';
  end if;
  insert into walkthru.media_assets
  select r.*
  from walkthru.media_assets m
  cross join lateral jsonb_populate_record(null::walkthru.media_assets, to_jsonb(m) || jsonb_build_object(
    'id', v_media -> m.id::text ->> 'id', 'owner_id', v_actor, 'walkthrough_id', v_new_id,
    'floor_id', case when m.floor_id is null then null
                     else v_floors ->> m.floor_id::text end,
    'node_id', v_nodes ->> m.node_id::text,
    -- The photo it is a copy of, as Walkthru keeps it for one from a job file.
    'client_id', case when starts_with(m.client_id, 'job:') then m.client_id
                      else 'job:' || m.id::text end, 'version', 1,
    'storage_path', v_media -> m.id::text ->> 'path',
    'local_path', null, 'created_during_recording_id', null,
    'created_at', v_now, 'updated_at', v_now)) r
  where m.walkthrough_id = p_source_walkthrough_id and m.deleted_at is null
    and v_nodes ? m.node_id::text;

  -- Notes on copied nodes, plus walkthrough and page notes. Notes made inside
  -- a recording stay with the recording, which is not copied.
  for v_note in
    select * from walkthru.notes n
    where n.walkthrough_id = p_source_walkthrough_id and n.deleted_at is null
      and (v_nodes ? n.node_id::text
           or (n.node_id is null and n.created_during_recording_id is null
               and (n.floor_id is null or v_floors ? n.floor_id::text)))
    order by n.updated_at, n.id
  loop
    v_stamp := v_stamp + interval '1 microsecond';
    v_id := gen_random_uuid();
    v_text := v_note.text;
    -- Every file and Node a note can name has an id in its name. Without one
    -- there is nothing to look for.
    if v_text ~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-' then
      for v_pair in select key, value from jsonb_each_text(v_blobs) loop
        v_text := replace(v_text, v_pair.key, v_pair.value);
      end loop;
      for v_pair in select key, value from jsonb_each_text(v_nodes) loop
        v_text := replace(v_text, v_pair.key, v_pair.value);
      end loop;
    end if;
    v_path := case when v_note.drawing_path is null then null
                   else v_blobs ->> v_note.drawing_path end;
    if v_note.drawing_path is not null and v_path is null then
      raise exception using errcode = 'PT409', message = 'The walkthrough changed while copying.';
    end if;
    insert into walkthru.notes
    select r.*
    from jsonb_populate_record(null::walkthru.notes, to_jsonb(v_note) || jsonb_build_object(
      'id', v_id, 'owner_id', v_actor, 'walkthrough_id', v_new_id,
      'floor_id', case when v_note.floor_id is null then null
                       else v_floors ->> v_note.floor_id::text end,
      'node_id', case when v_note.node_id is null then null
                      else v_nodes ->> v_note.node_id::text end,
      'client_id', gen_random_uuid(), 'version', 1, 'text', v_text,
      'drawing_path', v_path, 'created_during_recording_id', null,
      'created_at', v_stamp, 'updated_at', v_stamp)) r;
    v_note_map := v_note_map || jsonb_build_object(v_note.id::text, v_id);
  end loop;

  for v_link in
    select * from walkthru.note_links l
    where l.walkthrough_id = p_source_walkthrough_id and l.deleted_at is null
      and v_note_map ? l.note_id::text and v_nodes ? l.node_id::text
  loop
    insert into walkthru.note_links
    select (jsonb_populate_record(null::walkthru.note_links, to_jsonb(v_link) || jsonb_build_object(
      'id', gen_random_uuid(), 'owner_id', v_actor, 'walkthrough_id', v_new_id,
      'note_id', v_note_map ->> v_link.note_id::text,
      'node_id', v_nodes ->> v_link.node_id::text,
      'created_at', v_now, 'updated_at', v_now))).*;
  end loop;

  insert into walkthru.annotations
  select r.*
  from (
    select a, row_number() over (order by a.created_at, a.id) as place
    from walkthru.annotations a
    where a.walkthrough_id = p_source_walkthrough_id and a.deleted_at is null
      and v_floors ? a.floor_id::text
  ) s
  cross join lateral jsonb_populate_record(null::walkthru.annotations, to_jsonb(s.a) || jsonb_build_object(
    'id', gen_random_uuid(), 'owner_id', v_actor, 'walkthrough_id', v_new_id,
    'floor_id', v_floors ->> (s.a).floor_id::text,
    'copied_from', coalesce((s.a).copied_from, (s.a).id),
    'client_id', gen_random_uuid(), 'version', 1,
    'created_at', v_stamp + s.place * interval '1 microsecond',
    'updated_at', v_stamp + s.place * interval '1 microsecond')) r
  order by s.place;

  for v_edit in
    select e.* from walkthru.imported_pdf_annotation_edits e
    where e.walkthrough_id = p_source_walkthrough_id
      and v_assets ? e.asset_id::text
      and (e.source_asset_id is null or v_assets ? e.source_asset_id::text)
  loop
    insert into walkthru.imported_pdf_annotation_edits
    select (jsonb_populate_record(null::walkthru.imported_pdf_annotation_edits, to_jsonb(v_edit) || jsonb_build_object(
      'id', gen_random_uuid(), 'created_by', v_actor, 'walkthrough_id', v_new_id,
      'floor_id', v_floors ->> v_edit.floor_id::text,
      'asset_id', v_assets -> v_edit.asset_id::text ->> 'id',
      'source_asset_id', case when v_edit.source_asset_id is null then null
                              else v_assets -> v_edit.source_asset_id::text ->> 'id' end,
      'revision', 1, 'last_mutation_id', gen_random_uuid(),
      'created_at', v_now, 'updated_at', v_now))).*;
  end loop;

  insert into walkthru.pdf_form_values (walkthrough_id, asset_id, field_id, field_name, field_type, value)
  select v_new_id, (v_assets -> f.asset_id::text ->> 'id')::uuid, f.field_id, f.field_name, f.field_type, f.value
  from walkthru.pdf_form_values f
  where f.walkthrough_id = p_source_walkthrough_id and v_assets ? f.asset_id::text;

  for v_place in
    select * from walkthru.page_locations p
    where p.walkthrough_id = p_source_walkthrough_id and v_floors ? p.floor_id::text
  loop
    insert into walkthru.page_locations
    select (jsonb_populate_record(null::walkthru.page_locations, to_jsonb(v_place) || jsonb_build_object(
      'id', gen_random_uuid(), 'owner_id', v_actor, 'walkthrough_id', v_new_id,
      'floor_id', v_floors ->> v_place.floor_id::text, 'version', 1,
      'created_at', v_now, 'updated_at', v_now))).*;
  end loop;

  -- Page order, pointed at the new floors and drawings. Entries for pages
  -- that were not copied are dropped.
  if v_source.page_order is not null and jsonb_typeof(v_source.page_order) = 'array' then
    select coalesce(jsonb_agg(
      e.value || jsonb_build_object('floorId', v_floors ->> (e.value ->> 'floorId'))
        || case when e.value ? 'assetId' and e.value ->> 'assetId' is not null
                then jsonb_build_object('assetId', v_assets -> (e.value ->> 'assetId') ->> 'id')
                else '{}'::jsonb end
      order by e.ordinality), '[]'::jsonb)
    into v_order
    from jsonb_array_elements(v_source.page_order) with ordinality e
    where v_floors ? (e.value ->> 'floorId')
      and (e.value ->> 'assetId' is null or v_assets ? (e.value ->> 'assetId'));
    update walkthru.walkthroughs
    set page_order = v_order
    where id = v_new_id;
  end if;

  return v_new_id;
end;
$function$;
$walk_copy$;
end
$kal1055copy$;
