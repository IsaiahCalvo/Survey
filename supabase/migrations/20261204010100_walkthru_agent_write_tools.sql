begin;

do $migration$
declare
  app_schema text;
  helper_schema text;
begin
  foreach app_schema in array array['public', 'walkthru'] loop
    if to_regprocedure(format('%I.agent_create_owned_node(uuid,uuid,uuid,text,integer,numeric,numeric,uuid)', app_schema)) is null then
      continue;
    end if;
    helper_schema := case when app_schema = 'public' then 'private' else 'walkthru_private' end;

    execute format($ddl$
      -- Extend the existing node insert as one transaction, so a failed
      -- Location write cannot leave a partially created node or break retries.
      create or replace function %1$I.agent_create_node_at_location(
        p_walkthrough_id uuid, p_floor_id uuid, p_owner_id uuid, p_client_id text,
        p_page_index integer, p_x_pct numeric, p_y_pct numeric, p_node_type_id uuid, p_location text
      )
      returns boolean
      language plpgsql security invoker set search_path = ''
      as $fn$
      declare
        v_node_id uuid;
      begin
        if current_user = 'service_role' then
          if not %1$I.agent_create_owned_node(
            p_owner_id, p_walkthrough_id, p_floor_id, p_client_id,
            p_page_index, p_x_pct, p_y_pct, p_node_type_id
          ) then
            raise insufficient_privilege using message = 'The walkthrough, floor, or Category is no longer available.';
          end if;
          select n.id into v_node_id from %1$I.nodes n
            where n.owner_id = p_owner_id and n.walkthrough_id = p_walkthrough_id
              and n.client_id = p_client_id and n.deleted_at is null;
        else
          if auth.uid() is distinct from p_owner_id then raise insufficient_privilege; end if;
          select n.id into v_node_id from %1$I.create_node_with_auto_name(
            p_walkthrough_id, p_floor_id, p_owner_id, p_client_id,
            p_page_index, p_x_pct, p_y_pct, p_node_type_id
          ) n;
        end if;

        update %1$I.nodes n set location = p_location
          where n.id = v_node_id and n.walkthrough_id = p_walkthrough_id and n.owner_id = p_owner_id;
        if not found then raise insufficient_privilege using message = 'The node Location could not be saved.'; end if;
        return true;
      end;
      $fn$;

      -- A shared token may only change its holder's nodes and notes. Hold
      -- the same parent and node locks as the original upsert during the check.
      create or replace function %1$I.agent_upsert_owned_node_note(
        p_actor_id uuid, p_walkthrough_id uuid, p_node_id uuid, p_text text, p_input_kind text,
        p_created_during_recording_id uuid, p_client_id text, p_expected_version integer default null
      )
      returns table(note_id uuid, updated_at timestamptz, version integer)
      language plpgsql security definer set search_path = ''
      as $fn$
      begin
        perform %2$I.lock_actor_walkthrough_write_access(p_actor_id, p_walkthrough_id);
        if not exists (
          select 1 from %1$I.walkthroughs w where w.id = p_walkthrough_id and w.owner_id = p_actor_id
        ) then raise insufficient_privilege; end if;

        perform 1 from %1$I.nodes n
          where n.id = p_node_id and n.walkthrough_id = p_walkthrough_id
            and n.owner_id = p_actor_id and n.deleted_at is null
          for update;
        if not found or exists (
          select 1 from %1$I.notes n
          where n.walkthrough_id = p_walkthrough_id and n.node_id = p_node_id
            and n.deleted_at is null and n.owner_id is distinct from p_actor_id
        ) then raise insufficient_privilege; end if;

        return query select * from %1$I.upsert_walkthrough_note_content(
          p_actor_id, p_walkthrough_id, p_node_id, p_text, p_input_kind,
          p_created_during_recording_id, p_client_id, p_expected_version
        );
      end;
      $fn$;

      -- Shared tokens use service_role, whose auth.uid() is empty.
      create or replace function %1$I.agent_storage_usage_bytes(p_actor_id uuid)
      returns bigint
      language sql stable security definer set search_path = ''
      as $fn$
        select coalesce(sum(case when o.metadata->>'size' ~ '^[0-9]+$'
          then (o.metadata->>'size')::bigint else 0 end), 0)::bigint
        from storage.objects o
        where o.bucket_id = 'walkthrough-assets' and split_part(o.name, '/', 1) = p_actor_id::text;
      $fn$;

      revoke all on function %1$I.agent_create_node_at_location(uuid,uuid,uuid,text,integer,numeric,numeric,uuid,text)
        from public, anon, authenticated;
      grant execute on function %1$I.agent_create_node_at_location(uuid,uuid,uuid,text,integer,numeric,numeric,uuid,text)
        to authenticated, service_role;
      revoke all on function %1$I.agent_upsert_owned_node_note(uuid,uuid,uuid,text,text,uuid,text,integer)
        from public, anon, authenticated;
      grant execute on function %1$I.agent_upsert_owned_node_note(uuid,uuid,uuid,text,text,uuid,text,integer)
        to service_role;
      revoke all on function %1$I.agent_storage_usage_bytes(uuid) from public, anon, authenticated;
      grant execute on function %1$I.agent_storage_usage_bytes(uuid) to service_role;
    $ddl$, app_schema, helper_schema);
  end loop;
end
$migration$;

notify pgrst, 'reload schema';
commit;
