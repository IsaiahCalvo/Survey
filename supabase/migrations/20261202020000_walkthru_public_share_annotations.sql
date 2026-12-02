-- Walkthru #574 companion migration (schema walkthru): include saved plan
-- annotations in public share bundles.
--
-- Companion to IsaiahCalvo/Walkthu PR #578
-- (`supabase/migrations/20261202020000_public_share_annotations.sql`). Live
-- Walkthru runs on Survey's database in schema `walkthru`, so migrations in
-- the Walkthru repo never reach live on their own.
--
-- Writes `walkthru.get_public_share_walkthrough(text)` in full inside one
-- transaction, keeping every existing token, expiry, and revoke check,
-- returned column, `SECURITY DEFINER`, `set search_path = ''`, and
-- `service_role`-only grant unchanged while adding `walkthrough.annotation_layers`
-- and the `annotations` jsonb column (live annotations on live floors or
-- legacy null floor, excluding hidden layers and owner-only columns).
--
-- Production has schema `walkthru` (KAL-579), but this repo's migrations do
-- not create it, so a database without schema `walkthru` skips this file
-- cleanly instead of failing. Guarded by `pg_get_function_result` so a second
-- run is a true no-op that leaves the function's OID, definition, and grants
-- unchanged.
begin;

do $walkthru_public_share_annotations$
declare
  v_oid oid;
begin
  if to_regnamespace('walkthru') is null
     or to_regclass('walkthru.walkthroughs') is null
     or to_regclass('walkthru.share_links') is null
     or to_regclass('walkthru.annotations') is null
     or to_regclass('walkthru.floors') is null then
    raise notice 'Walkthru #574 public share annotations skipped: schema walkthru is not in this database';
    return;
  end if;

  select p.oid
    into v_oid
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'walkthru'
    and p.proname = 'get_public_share_walkthrough'
    and pg_catalog.oidvectortypes(p.proargtypes) = 'text';

  if v_oid is not null
     and position('annotations jsonb' in pg_catalog.pg_get_function_result(v_oid)) > 0 then
    return;
  end if;

  execute $sql$
drop function if exists walkthru.get_public_share_walkthrough(text);

create function walkthru.get_public_share_walkthrough(p_token text)
returns table (
  link_created_at timestamptz,
  link_expires_at timestamptz,
  walkthrough jsonb,
  floors jsonb,
  nodes jsonb,
  media_assets jsonb,
  notes jsonb,
  audio_recordings jsonb,
  transcripts jsonb,
  action_items jsonb,
  imported_pdf_annotation_edits jsonb,
  annotations jsonb
)
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_share record;
begin
  if nullif(btrim(p_token), '') is null or length(p_token) > 512 then
    return;
  end if;

  update walkthru.share_links link
  set view_count = link.view_count + 1,
      last_viewed_at = now()
  from walkthru.walkthroughs walkthrough
  where link.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and link.revoked_at is null
    and link.expires_at > now()
    and walkthrough.id = link.walkthrough_id
    and walkthrough.deleted_at is null
  returning link.walkthrough_id, link.created_at, link.expires_at
    into v_share;
  if not found then
    return;
  end if;

  return query
  with public_walkthrough as (
    select
      walkthrough.id,
      walkthrough.name,
      walkthrough.address,
      walkthrough.status,
      walkthrough.updated_at,
      walkthrough.owner_id,
      walkthrough.page_order,
      walkthrough.annotation_layers
    from walkthru.walkthroughs walkthrough
    where walkthrough.id = v_share.walkthrough_id
      and walkthrough.deleted_at is null
  ),
  walkthrough_layers as (
    select
      btrim(layer ->> 'id') as id,
      ((layer -> 'visible') is distinct from 'false'::jsonb) as visible
    from public_walkthrough walkthrough_row
    cross join lateral jsonb_array_elements(
      case
        when jsonb_typeof(walkthrough_row.annotation_layers -> 'layers') = 'array'
          then walkthrough_row.annotation_layers -> 'layers'
        else '[]'::jsonb
      end
    ) as layer
    where jsonb_typeof(layer) = 'object'
      and nullif(btrim(layer ->> 'id'), '') is not null
  ),
  public_floors as (
    select
      floor.id,
      floor.name,
      floor.level_index,
      floor.active_asset_id,
      coalesce(
        (
          select jsonb_agg(to_jsonb(asset_row) order by asset_row.kind, asset_row.id)
          from (
            select
              asset.id,
              asset.kind,
              asset.format,
              asset.storage_path,
              asset.original_filename,
              asset.width,
              asset.height,
              asset.source_asset_id
            from walkthru.floor_assets asset
            where asset.walkthrough_id = v_share.walkthrough_id
              and asset.floor_id = floor.id
              and asset.deleted_at is null
            order by asset.kind, asset.id
          ) asset_row
        ),
        '[]'::jsonb
      ) floor_assets
    from walkthru.floors floor
    where floor.walkthrough_id = v_share.walkthrough_id
      and floor.deleted_at is null
  ),
  public_nodes as (
    select
      node.id,
      node.floor_id,
      node.title,
      node.page_index,
      node.x_pct,
      node.y_pct,
      node.x,
      node.y,
      node.updated_at,
      node.node_type_id,
      node.created_during_recording_id
    from walkthru.nodes node
    where node.walkthrough_id = v_share.walkthrough_id
      and node.deleted_at is null
  ),
  public_media_assets as (
    select
      media.id,
      media.kind,
      media.node_id,
      media.captured_at_ms,
      media.storage_path,
      media.created_during_recording_id
    from walkthru.media_assets media
    where media.walkthrough_id = v_share.walkthrough_id
      and media.deleted_at is null
  ),
  public_notes as (
    select
      note.id,
      note.node_id,
      note.floor_id,
      note.walkthrough_id,
      note.input_kind,
      note.text,
      note.updated_at,
      note.created_during_recording_id
    from walkthru.notes note
    where note.walkthrough_id = v_share.walkthrough_id
      and note.deleted_at is null
  ),
  public_audio_recordings as (
    select
      recording.id,
      recording.duration_ms,
      recording.storage_path,
      recording.started_at,
      recording.ended_at,
      recording.paused_at,
      recording.paused_duration_ms
    from walkthru.audio_recordings recording
    where recording.walkthrough_id = v_share.walkthrough_id
      and recording.deleted_at is null
  ),
  public_transcripts as (
    select
      transcript.id,
      transcript.recording_id,
      transcript.kind,
      transcript.storage_path,
      transcript.created_at
    from walkthru.transcripts transcript
    where transcript.walkthrough_id = v_share.walkthrough_id
      and transcript.deleted_at is null
  ),
  public_action_items as (
    select
      item.id,
      item.transcript_id,
      item.title,
      item.status,
      item.created_at
    from walkthru.action_items item
    where item.walkthrough_id = v_share.walkthrough_id
      and item.deleted_at is null
  ),
  public_imported_pdf_annotation_edits as (
    select
      edit.walkthrough_id,
      edit.floor_id,
      edit.asset_id,
      edit.source_asset_id,
      edit.page_index,
      edit.source_annotation_id,
      edit.left_pct,
      edit.top_pct,
      edit.width_pct,
      edit.height_pct,
      edit.rotation_deg,
      edit.hidden,
      edit.style,
      edit.copy_source_id,
      edit.copy_origin,
      edit.revision,
      edit.updated_at
    from walkthru.imported_pdf_annotation_edits edit
    join walkthru.floors floor
      on floor.id = edit.floor_id
     and floor.walkthrough_id = edit.walkthrough_id
     and floor.active_asset_id = edit.asset_id
     and floor.deleted_at is null
    join walkthru.floor_assets asset
      on asset.id = edit.asset_id
     and asset.walkthrough_id = edit.walkthrough_id
     and asset.floor_id = edit.floor_id
     and asset.format = 'pdf'
     and asset.deleted_at is null
     and coalesce(asset.source_asset_id, asset.id) = edit.source_asset_id
    join walkthru.floor_assets source
      on source.id = edit.source_asset_id
     and source.walkthrough_id = edit.walkthrough_id
     and source.floor_id = edit.floor_id
     and source.kind = 'source'
     and source.format = 'pdf'
     and source.deleted_at is null
    where edit.walkthrough_id = v_share.walkthrough_id
    order by edit.asset_id, edit.page_index, edit.source_annotation_id
    limit 10000
  ),
  public_annotations as (
    select
      annotation.id,
      annotation.walkthrough_id,
      annotation.floor_id,
      annotation.page_index,
      annotation.kind,
      annotation.stroke,
      annotation.version,
      annotation.updated_at,
      annotation.created_at
    from walkthru.annotations annotation
    where annotation.walkthrough_id = v_share.walkthrough_id
      and annotation.deleted_at is null
      and (
        annotation.floor_id is null
        or exists (
          select 1
          from walkthru.floors floor
          where floor.id = annotation.floor_id
            and floor.walkthrough_id = v_share.walkthrough_id
            and floor.deleted_at is null
        )
      )
      and not exists (
        select 1
        from walkthrough_layers hidden_layer
        where not hidden_layer.visible
          and hidden_layer.id = coalesce(
            (
              select matched.id
              from walkthrough_layers matched
              where matched.id = nullif(btrim(annotation.stroke ->> 'layerId'), '')
              limit 1
            ),
            'default'
          )
      )
    order by annotation.created_at asc, annotation.id asc
    limit 10000
  )
  select
    v_share.created_at,
    v_share.expires_at,
    (
      select to_jsonb(walkthrough_record)
      from public_walkthrough walkthrough_record
    ),
    coalesce(
      (
        select jsonb_agg(to_jsonb(floor) order by floor.level_index)
        from public_floors floor
      ),
      '[]'::jsonb
    ),
    coalesce(
      (
        select jsonb_agg(to_jsonb(node) order by node.updated_at desc)
        from public_nodes node
      ),
      '[]'::jsonb
    ),
    coalesce(
      (
        select jsonb_agg(to_jsonb(media) order by media.captured_at_ms)
        from public_media_assets media
      ),
      '[]'::jsonb
    ),
    coalesce(
      (
        select jsonb_agg(to_jsonb(note) order by note.updated_at desc)
        from public_notes note
      ),
      '[]'::jsonb
    ),
    coalesce(
      (
        select jsonb_agg(to_jsonb(recording) order by recording.started_at desc)
        from public_audio_recordings recording
      ),
      '[]'::jsonb
    ),
    coalesce(
      (
        select jsonb_agg(to_jsonb(transcript) order by transcript.created_at desc)
        from public_transcripts transcript
      ),
      '[]'::jsonb
    ),
    coalesce(
      (
        select jsonb_agg(to_jsonb(item) order by item.created_at desc)
        from public_action_items item
      ),
      '[]'::jsonb
    ),
    coalesce(
      (
        select jsonb_agg(
          to_jsonb(edit)
          order by edit.asset_id, edit.page_index, edit.source_annotation_id
        )
        from public_imported_pdf_annotation_edits edit
      ),
      '[]'::jsonb
    ),
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', annotation.id,
            'walkthrough_id', annotation.walkthrough_id,
            'floor_id', annotation.floor_id,
            'page_index', annotation.page_index,
            'kind', annotation.kind,
            'stroke', annotation.stroke,
            'version', annotation.version,
            'updated_at', annotation.updated_at
          )
          order by annotation.created_at asc, annotation.id asc
        )
        from public_annotations annotation
      ),
      '[]'::jsonb
    );
end;
$fn$;

revoke all on function walkthru.get_public_share_walkthrough(text)
  from public, anon, authenticated, service_role;
grant execute on function walkthru.get_public_share_walkthrough(text)
  to service_role;
  $sql$;
end
$walkthru_public_share_annotations$;

notify pgrst, 'reload schema';

commit;
