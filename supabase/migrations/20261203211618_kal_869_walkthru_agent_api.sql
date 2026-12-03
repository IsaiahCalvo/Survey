-- Survey owns token issuance, rotation and revocation. The view keeps the
-- issuer's hashes in one place and gives Walkthru a service-only read contract.
do $migration$
declare
  target_schema text;
begin
  if to_regclass('public.agent_links') is not null
     and to_regclass('public.agent_tokens') is null then
    execute $view$
      create view public.agent_tokens with (security_invoker = true) as
        select user_id, token_hash, status, token_expires_at, scopes
        from public.agent_links
        where status = 'approved' and token_hash is not null
    $view$;
    revoke all on public.agent_tokens from public, anon, authenticated;
    grant select on public.agent_tokens to service_role;
  end if;

  foreach target_schema in array array['walkthru', 'public'] loop
    if to_regclass(format('%I.node_types', target_schema)) is null
       or to_regclass(format('%I.walkthroughs', target_schema)) is null then
      continue;
    end if;

    execute format($ddl$
      alter table %1$I.node_types
        add column if not exists agent_fields jsonb not null default '{}'::jsonb
          check (jsonb_typeof(agent_fields) = 'object'),
        add column if not exists agent_defaults jsonb not null default '{}'::jsonb
          check (jsonb_typeof(agent_defaults) = 'object');

      create or replace function %1$I.agent_delete_template(p_actor_id uuid, p_template_id uuid)
      returns boolean
      language plpgsql
      security invoker
      set search_path = %1$I, pg_temp
      as $body$
      declare
        company_id uuid;
      begin
        if current_user <> 'service_role' then
          if auth.uid() is distinct from p_actor_id then
            return false;
          end if;
        end if;

        select t.organization_id into company_id from templates t
        where t.id = p_template_id and t.owner_id = p_actor_id and t.deleted_at is null
          and (t.organization_id is null or exists (
            select 1 from organization_members m where m.organization_id = t.organization_id
              and m.user_id = p_actor_id and m.status = 'active' and m.role in ('owner', 'admin', 'member')
          ))
        for update;
        if not found then
          return false;
        end if;

        update node_types set template_id = null
        where template_id = p_template_id and owner_id = p_actor_id and walkthrough_id is null
          and organization_id is not distinct from company_id and deleted_at is null;
        update templates set deleted_at = now()
        where id = p_template_id and owner_id = p_actor_id and deleted_at is null;
        if not found then
          raise insufficient_privilege using message = 'Template update no longer allowed';
        end if;
        return true;
      end;
      $body$;

      -- A shared token uses service_role. Keep even the auto-name query on
      -- the token owner's rows and verify the parent and references here.
      create or replace function %1$I.agent_create_owned_node(
        p_owner_id uuid, p_walkthrough_id uuid, p_floor_id uuid, p_client_id text,
        p_page_index integer, p_x_pct numeric, p_y_pct numeric, p_node_type_id uuid
      )
      returns boolean
      language plpgsql
      security invoker
      set search_path = %1$I, pg_temp
      as $body$
      declare
        company_id uuid;
        node_number bigint;
      begin
        select w.organization_id into company_id from walkthroughs w
        where w.id = p_walkthrough_id and w.owner_id = p_owner_id and w.deleted_at is null
          and (w.organization_id is null or exists (
            select 1 from organization_members m where m.organization_id = w.organization_id
              and m.user_id = p_owner_id and m.status = 'active' and m.role in ('owner', 'admin', 'member')
          ))
        for update;
        if not found or not exists (
          select 1 from floors f
          where f.id = p_floor_id and f.walkthrough_id = p_walkthrough_id
            and f.owner_id = p_owner_id and f.deleted_at is null
        ) then
          return false;
        end if;

        if p_node_type_id is not null and not exists (
          select 1 from node_types c where c.id = p_node_type_id and c.owner_id = p_owner_id
            and c.deleted_at is null
            and (c.walkthrough_id is null or c.walkthrough_id = p_walkthrough_id)
            and (c.organization_id is null or c.organization_id = company_id)
        ) then
          return false;
        end if;

        select greatest(count(*), coalesce(max((substring(title from '^Node ([0-9]{1,9})$'))::integer), 0)) + 1
        into node_number from nodes
        where walkthrough_id = p_walkthrough_id and owner_id = p_owner_id and deleted_at is null;

        insert into nodes (
          owner_id, organization_id, walkthrough_id, floor_id, node_type_id, client_id,
          title, page_index, x_pct, y_pct
        ) values (
          p_owner_id, company_id, p_walkthrough_id, p_floor_id, p_node_type_id, p_client_id,
          'Node ' || node_number, p_page_index, p_x_pct, p_y_pct
        );
        return true;
      end;
      $body$;

      create or replace function %1$I.agent_delete_node(p_actor_id uuid, p_walkthrough_id uuid, p_node_id uuid)
      returns boolean
      language plpgsql
      security invoker
      set search_path = %1$I, pg_temp
      as $body$
      declare
        deleted_time timestamptz := now();
      begin
        if current_user <> 'service_role' then
          if auth.uid() is distinct from p_actor_id then
            return false;
          end if;
        end if;

        update nodes n set deleted_at = deleted_time
        where n.id = p_node_id and n.walkthrough_id = p_walkthrough_id and n.deleted_at is null
          and exists (
            select 1 from walkthroughs w where w.id = p_walkthrough_id and w.deleted_at is null
              and (current_user <> 'service_role' or (w.owner_id = p_actor_id and n.owner_id = p_actor_id))
              and ((w.organization_id is null and w.owner_id = p_actor_id) or exists (
                select 1 from organization_members m where m.organization_id = w.organization_id
                  and m.user_id = p_actor_id and m.status = 'active' and m.role in ('owner', 'admin', 'member')
              ))
          );
        if not found then
          return false;
        end if;

        update notes set deleted_at = deleted_time
        where node_id = p_node_id and walkthrough_id = p_walkthrough_id and deleted_at is null
          and (current_user <> 'service_role' or owner_id = p_actor_id);
        update media_assets set deleted_at = deleted_time
        where node_id = p_node_id and walkthrough_id = p_walkthrough_id and deleted_at is null
          and (current_user <> 'service_role' or owner_id = p_actor_id);
        update audio_ranges set deleted_at = deleted_time
        where node_id = p_node_id and walkthrough_id = p_walkthrough_id and deleted_at is null
          and (current_user <> 'service_role' or owner_id = p_actor_id);
        return true;
      end;
      $body$;

      revoke all on function %1$I.agent_delete_template(uuid, uuid) from public, anon;
      revoke all on function %1$I.agent_delete_node(uuid, uuid, uuid) from public, anon;
      revoke all on function %1$I.agent_create_owned_node(uuid, uuid, uuid, text, integer, numeric, numeric, uuid)
        from public, anon, authenticated;
      grant execute on function %1$I.agent_delete_template(uuid, uuid) to authenticated, service_role;
      grant execute on function %1$I.agent_delete_node(uuid, uuid, uuid) to authenticated, service_role;
      grant execute on function %1$I.agent_create_owned_node(uuid, uuid, uuid, text, integer, numeric, numeric, uuid)
        to service_role;
    $ddl$, target_schema);
  end loop;
end;
$migration$;
