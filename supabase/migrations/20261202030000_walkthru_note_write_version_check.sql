-- Walkthru #579 companion migration (schema walkthru): enforce optimistic
-- version checks on note upserts.
--
-- Companion to IsaiahCalvo/Walkthu PR #580
-- (`supabase/migrations/20261202030000_note_version_conflict_check.sql`). Live
-- Walkthru runs on Survey's database in schema `walkthru`, so migrations in
-- the Walkthru repo never reach live on their own.
--
-- Prevents an offline draft reconnecting from silently overwriting a newer
-- note saved in another session. Writes `walkthru.upsert_walkthrough_note_content`
-- in full inside one transaction: drops the legacy 7-argument signature and
-- creates the 8-argument function (with `p_expected_version integer default null`)
-- returning `(note_id uuid, updated_at timestamptz, version integer)`, keeping
-- `SECURITY DEFINER`, `set search_path = pg_catalog, walkthru, walkthru_private, pg_temp`,
-- and `service_role`-only grants unchanged.
--
-- Behavior when `p_expected_version` is supplied:
--   - Matches the live row's version (or `0` when no live row exists yet):
--     writes the update / inserts version 1 and returns the new version.
--   - Older than the live row's version, AND the live row already has the
--     exact same `text` and `input_kind` (lost-reply retry, like Walkthru #576):
--     returns the existing `(id, updated_at, version)` without bumping version.
--   - Otherwise (stale write against newer text, or missing row when expecting
--     version > 0): raises SQLSTATE `PT409` (`note version conflict`), which
--     PostgREST maps to HTTP 409 without retrying.
--
-- Behavior when `p_expected_version` is NULL (legacy callers):
--   - Preserves the existing unconditional upsert semantics.
--
-- Production has schema `walkthru` (KAL-579), but this repo's migrations do
-- not create it, so a database without schema `walkthru` skips this file
-- cleanly instead of failing. Guarded by `pg_proc` signature +
-- `pg_get_function_result` so a second run is a true no-op that leaves the
-- function's OID, definition, and grants unchanged.
begin;

do $walkthru_note_write_version_check$
declare
  v_oid oid;
  v_legacy_exists boolean;
begin
  if to_regnamespace('walkthru') is null
     or to_regnamespace('walkthru_private') is null
     or to_regclass('walkthru.notes') is null
     or to_regclass('walkthru.nodes') is null
     or to_regclass('walkthru.audio_recordings') is null then
    raise notice 'Walkthru #579 note write version check skipped: schema walkthru is not in this database';
    return;
  end if;

  select p.oid
    into v_oid
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'walkthru'
    and p.proname = 'upsert_walkthrough_note_content'
    and pg_catalog.oidvectortypes(p.proargtypes) =
      'uuid, uuid, uuid, text, text, uuid, text, integer';

  select exists (
    select 1
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'walkthru'
      and p.proname = 'upsert_walkthrough_note_content'
      and pg_catalog.oidvectortypes(p.proargtypes) =
        'uuid, uuid, uuid, text, text, uuid, text'
  ) into v_legacy_exists;

  if v_oid is not null
     and not v_legacy_exists
     and position('version integer' in pg_catalog.pg_get_function_result(v_oid)) > 0 then
    return;
  end if;

  execute $sql$
drop function if exists walkthru.upsert_walkthrough_note_content(
  uuid, uuid, uuid, text, text, uuid, text
);
drop function if exists walkthru.upsert_walkthrough_note_content(
  uuid, uuid, uuid, text, text, uuid, text, integer
);

-- Both node notes and walkthrough notes enter through one short transaction.
-- Actor attribution is set only on insert; collaborator updates do not rewrite
-- the original author, and a soft-deleted note creates a fresh live identity.
create function walkthru.upsert_walkthrough_note_content(
  p_actor_id uuid,
  p_walkthrough_id uuid,
  p_node_id uuid,
  p_text text,
  p_input_kind text,
  p_created_during_recording_id uuid,
  p_client_id text,
  p_expected_version integer default null
)
returns table(note_id uuid, updated_at timestamptz, version integer)
language plpgsql
security definer
set search_path = pg_catalog, walkthru, walkthru_private, pg_temp
as $fn$
declare
  v_organization_id uuid;
  v_note_id uuid;
  v_updated_at timestamptz;
  v_version integer;
  v_existing record;
  v_now timestamptz := now();
begin
  if not walkthru_private.is_trusted_audio_server_request() then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_actor_id is null or p_walkthrough_id is null
     or p_text is null or length(p_text) > 1000000
     or p_input_kind not in ('typed', 'freehand')
     or nullif(trim(coalesce(p_client_id, '')), '') is null
     or (p_expected_version is not null and p_expected_version < 0) then
    raise exception 'note input is invalid' using errcode = '22023';
  end if;

  v_organization_id := walkthru_private.lock_actor_walkthrough_write_access(
    p_actor_id, p_walkthrough_id
  );
  if not walkthru_private.user_can_access_pending_walkthrough(
    p_actor_id, p_walkthrough_id
  ) then
    raise exception 'note authorization failed' using errcode = '42501';
  end if;
  if p_node_id is not null then
    perform 1 from walkthru.nodes node
    where node.id = p_node_id
      and node.walkthrough_id = p_walkthrough_id
      and node.deleted_at is null
    for share;
    if not found then
      raise exception 'note target is unavailable' using errcode = '42501';
    end if;
  end if;
  if p_created_during_recording_id is not null and not exists (
    select 1 from walkthru.audio_recordings recording
    where recording.id = p_created_during_recording_id
      and recording.walkthrough_id = p_walkthrough_id
      and recording.deleted_at is null
  ) then
    raise exception 'note recording is unavailable' using errcode = '22023';
  end if;

  if p_expected_version is null then
    if p_node_id is not null then
      insert into walkthru.notes as note(
        owner_id, organization_id, walkthrough_id, floor_id, node_id,
        client_id, version, input_kind, text, created_during_recording_id,
        updated_at
      ) values (
        p_actor_id, v_organization_id, p_walkthrough_id, null, p_node_id,
        p_client_id, 1, p_input_kind, p_text,
        p_created_during_recording_id, v_now
      )
      on conflict (walkthrough_id, node_id)
        where deleted_at is null and node_id is not null
      do update set
        text = excluded.text,
        input_kind = excluded.input_kind,
        created_during_recording_id = coalesce(
          excluded.created_during_recording_id,
          note.created_during_recording_id
        ),
        version = note.version + 1,
        updated_at = v_now
      returning note.id, note.updated_at, note.version
        into v_note_id, v_updated_at, v_version;
    else
      insert into walkthru.notes as note(
        owner_id, organization_id, walkthrough_id, floor_id, node_id,
        client_id, version, input_kind, text, created_during_recording_id,
        updated_at
      ) values (
        p_actor_id, v_organization_id, p_walkthrough_id, null, null,
        p_client_id, 1, p_input_kind, p_text,
        p_created_during_recording_id, v_now
      )
      on conflict (walkthrough_id)
        where deleted_at is null and node_id is null and floor_id is null
      do update set
        text = excluded.text,
        input_kind = excluded.input_kind,
        created_during_recording_id = coalesce(
          excluded.created_during_recording_id,
          note.created_during_recording_id
        ),
        version = note.version + 1,
        updated_at = v_now
      returning note.id, note.updated_at, note.version
        into v_note_id, v_updated_at, v_version;
    end if;

    return query select v_note_id, v_updated_at, v_version;
    return;
  end if;

  -- Optimistic version check path: lock the live note row (if any) first.
  if p_node_id is not null then
    select note.id, note.text, note.input_kind, note.version, note.updated_at
      into v_existing
    from walkthru.notes note
    where note.walkthrough_id = p_walkthrough_id
      and note.node_id = p_node_id
      and note.deleted_at is null
    for update;
  else
    select note.id, note.text, note.input_kind, note.version, note.updated_at
      into v_existing
    from walkthru.notes note
    where note.walkthrough_id = p_walkthrough_id
      and note.node_id is null
      and note.floor_id is null
      and note.deleted_at is null
    for update;
  end if;

  if found then
    if v_existing.version = p_expected_version then
      update walkthru.notes note
      set text = p_text,
          input_kind = p_input_kind,
          created_during_recording_id = coalesce(
            p_created_during_recording_id,
            note.created_during_recording_id
          ),
          version = note.version + 1,
          updated_at = v_now
      where note.id = v_existing.id
      returning note.id, note.updated_at, note.version
        into v_note_id, v_updated_at, v_version;

      return query select v_note_id, v_updated_at, v_version;
      return;
    end if;

    -- Lost-reply retry: an earlier write from this base version already
    -- landed with the exact same content, so count it as saved without
    -- bumping version again.
    if v_existing.version > p_expected_version
       and v_existing.text is not distinct from p_text
       and v_existing.input_kind = p_input_kind then
      return query select v_existing.id, v_existing.updated_at, v_existing.version;
      return;
    end if;

    raise exception 'note version conflict' using errcode = 'PT409';
  end if;

  -- No live note exists yet. Only an initial write (expected version 0) may
  -- create it; expecting a positive version means the row disappeared.
  if p_expected_version <> 0 then
    raise exception 'note version conflict' using errcode = 'PT409';
  end if;

  if p_node_id is not null then
    insert into walkthru.notes as note(
      owner_id, organization_id, walkthrough_id, floor_id, node_id,
      client_id, version, input_kind, text, created_during_recording_id,
      updated_at
    ) values (
      p_actor_id, v_organization_id, p_walkthrough_id, null, p_node_id,
      p_client_id, 1, p_input_kind, p_text,
      p_created_during_recording_id, v_now
    )
    on conflict (walkthrough_id, node_id)
      where deleted_at is null and node_id is not null
    do nothing
    returning note.id, note.updated_at, note.version
      into v_note_id, v_updated_at, v_version;
  else
    insert into walkthru.notes as note(
      owner_id, organization_id, walkthrough_id, floor_id, node_id,
      client_id, version, input_kind, text, created_during_recording_id,
      updated_at
    ) values (
      p_actor_id, v_organization_id, p_walkthrough_id, null, null,
      p_client_id, 1, p_input_kind, p_text,
      p_created_during_recording_id, v_now
    )
    on conflict (walkthrough_id)
      where deleted_at is null and node_id is null and floor_id is null
    do nothing
    returning note.id, note.updated_at, note.version
      into v_note_id, v_updated_at, v_version;
  end if;

  if v_note_id is not null then
    return query select v_note_id, v_updated_at, v_version;
    return;
  end if;

  -- Another writer inserted the initial row concurrently; re-read it to
  -- check whether it matches (lost-reply / duplicate) or conflicts.
  if p_node_id is not null then
    select note.id, note.text, note.input_kind, note.version, note.updated_at
      into v_existing
    from walkthru.notes note
    where note.walkthrough_id = p_walkthrough_id
      and note.node_id = p_node_id
      and note.deleted_at is null
    for update;
  else
    select note.id, note.text, note.input_kind, note.version, note.updated_at
      into v_existing
    from walkthru.notes note
    where note.walkthrough_id = p_walkthrough_id
      and note.node_id is null
      and note.floor_id is null
      and note.deleted_at is null
    for update;
  end if;

  if found
     and v_existing.version > p_expected_version
     and v_existing.text is not distinct from p_text
     and v_existing.input_kind = p_input_kind then
    return query select v_existing.id, v_existing.updated_at, v_existing.version;
    return;
  end if;

  raise exception 'note version conflict' using errcode = 'PT409';
end;
$fn$;

revoke all on function walkthru.upsert_walkthrough_note_content(
  uuid, uuid, uuid, text, text, uuid, text, integer
) from public, anon, authenticated, service_role;
grant execute on function walkthru.upsert_walkthrough_note_content(
  uuid, uuid, uuid, text, text, uuid, text, integer
) to service_role;
  $sql$;
end
$walkthru_note_write_version_check$;

notify pgrst, 'reload schema';

commit;
