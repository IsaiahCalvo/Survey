begin;

do $migration$
declare
  app_schema text;
  helper_schema text;
  ledger_function regprocedure;
  ledger_definition text;
begin
  foreach app_schema in array array['public', 'walkthru'] loop
    helper_schema := case when app_schema = 'public' then 'private' else 'walkthru_private' end;

    if to_regprocedure(format('%I.current_user_has_active_walkthrough_share(uuid)', helper_schema)) is not null
       and to_regprocedure(format('%I.claim_my_walkthrough_shares()', app_schema)) is not null then
      execute format($ddl$
        create or replace function %2$I.current_user_has_active_walkthrough_share(p_walkthrough_id uuid)
        returns boolean
        language sql stable security definer set search_path = ''
        as $fn$
          select (select auth.uid()) is not null and exists (
            select 1 from %1$I.walkthrough_shares s
            join %1$I.walkthroughs w on w.id = s.walkthrough_id
            where s.walkthrough_id = p_walkthrough_id
              and w.deleted_at is null and s.revoked_at is null
              and (
                s.invitee_user_id = (select auth.uid())
                or (
                  s.invitee_user_id is null and s.expires_at > now()
                  and exists (
                    select 1 from auth.users u
                    where u.id = (select auth.uid()) and u.email_confirmed_at is not null
                      and lower(u.email::text) = lower((select auth.jwt() ->> 'email'))
                      and lower(u.email::text) = lower(s.invitee_email::text)
                  )
                )
              )
          );
        $fn$;

        create or replace function %1$I.current_user_walkthrough_share_role(p_walkthrough_id uuid)
        returns text
        language sql stable security definer set search_path = ''
        as $fn$
          select case
            when not %2$I.current_user_has_active_walkthrough_share(p_walkthrough_id) then null
            when exists (
              select 1 from %1$I.walkthrough_shares s
              where s.walkthrough_id = p_walkthrough_id and s.revoked_at is null
                and s.invitee_user_id = (select auth.uid()) and s.role = 'editor'
            ) then 'editor'
            else 'viewer'
          end;
        $fn$;

        revoke all on function %1$I.current_user_walkthrough_share_role(uuid) from public, anon;
        grant execute on function %1$I.current_user_walkthrough_share_role(uuid) to authenticated;
      $ddl$, app_schema, helper_schema);
    end if;

    if to_regclass(format('%I.walkthroughs', app_schema)) is null
       or to_regclass(format('%I.organization_invites', app_schema)) is null then
      continue;
    end if;

    execute format($ddl$
      create or replace function %1$I.accept_organization_invite(p_token text, p_actor_id uuid)
      returns boolean
      language plpgsql security definer set search_path = ''
      as $fn$
      declare
        v_email text;
        v_invite %1$I.organization_invites%%rowtype;
        v_now timestamptz := clock_timestamp();
      begin
        select u.email into v_email from auth.users u
          where u.id = p_actor_id and u.email_confirmed_at is not null
          for share;
        if v_email is null then return false; end if;

        update %1$I.organization_invites i
          set status = 'accepted', accepted_by = p_actor_id, accepted_at = v_now, updated_at = v_now
          where i.token = p_token and i.status = 'pending' and i.expires_at > clock_timestamp()
            and lower(i.invited_email::text) = lower(v_email)
          returning i.* into v_invite;
        if not found then return false; end if;

        -- Keep the role of an existing Owner or active Admin. The invite and
        -- membership commit together, so a failed member write can be retried.
        insert into %1$I.organization_members as m (
          organization_id, user_id, email, role, status, joined_at, removed_at, updated_at
        ) values (
          v_invite.organization_id, p_actor_id, v_email, v_invite.role, 'active', v_now, null, v_now
        )
        on conflict (organization_id, user_id) do update
          set email = excluded.email, status = 'active',
              role = case when m.role = 'owner' or (m.role = 'admin' and m.status = 'active')
                         then m.role else excluded.role end,
              joined_at = case when m.status = 'active' then m.joined_at else excluded.joined_at end,
              removed_at = null, updated_at = v_now
          where m.status <> 'active' or (m.role = 'member' and excluded.role = 'admin');
        return true;
      end;
      $fn$;

      revoke all on function %1$I.accept_organization_invite(text, uuid) from public, anon, authenticated;
      grant execute on function %1$I.accept_organization_invite(text, uuid) to service_role;
    $ddl$, app_schema);
  end loop;

  if to_regnamespace('walkthru') is not null then
    execute $ddl$
      create or replace function walkthru.r2_limits()
      returns table (max_bytes bigint, max_class_a bigint, max_class_b bigint)
      language sql immutable set search_path = ''
      as $fn$
        select 1500000000::bigint, 150000::bigint, 1500000::bigint;
      $fn$;
      revoke all on function walkthru.r2_limits() from public, anon, authenticated;
      grant execute on function walkthru.r2_limits() to service_role;
    $ddl$;

    -- Some shared installations already have the Walkthru ledger, with its
    -- limit calls still pointing at Survey's public function.
    foreach ledger_function in array array[
      to_regprocedure('walkthru.r2_reserve(bigint,bigint)'),
      to_regprocedure('walkthru.r2_claim_copy(text,bigint,bigint)')
    ] loop
      if ledger_function is not null then
        ledger_definition := pg_get_functiondef(ledger_function);
        if position('public.r2_limits()' in ledger_definition) > 0 then
          execute replace(ledger_definition, 'public.r2_limits()', 'walkthru.r2_limits()');
        end if;
      end if;
    end loop;
  end if;
end
$migration$;

notify pgrst, 'reload schema';
commit;
