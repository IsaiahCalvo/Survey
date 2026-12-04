do $migration$
declare
  app_schema text;
  helper_schema text;
begin
  foreach app_schema in array array['public', 'walkthru'] loop
    helper_schema := case when app_schema = 'public' then 'private' else 'walkthru_private' end;

    if to_regclass(format('%I.walkthrough_guest_links', app_schema)) is not null then
      execute format($ddl$
        -- Keep the prior limit for links that already exist.
        alter table %1$I.walkthrough_guest_links
          add column if not exists max_guests integer not null default 50 check (max_guests > 0);
        alter table %1$I.walkthrough_guest_links alter column max_guests set default 1;

        create or replace function %1$I.create_walkthrough_guest_link(p_walkthrough_id uuid,
          p_expires_in text default '1 day'
        )
        returns table (id uuid, token text, role text, expires_at timestamptz)
        language plpgsql
        volatile
        security definer
        set search_path = pg_catalog, %1$I, %2$I, extensions
        as $fn$
        #variable_conflict use_column
        declare
          v_uid uuid := auth.uid();
          v_interval interval;
          v_token text;
          v_row %1$I.walkthrough_guest_links;
        begin
          if v_uid is null or %2$I.is_guest_session() then
            raise exception 'Not allowed' using errcode = '42501';
          end if;
          if not %2$I.current_user_can_manage_walkthrough(p_walkthrough_id) then
            raise exception 'Walkthrough not found' using errcode = '42501';
          end if;
          v_interval := case p_expires_in
            when '4 hours' then interval '4 hours'
            when '1 day' then interval '24 hours'
            when '1 week' then interval '7 days'
            when '1 month' then interval '1 month'
            when '2 months' then interval '2 months'
            when '6 months' then interval '6 months'
          end;
          if v_interval is null then
            raise exception 'Pick how long the link works' using errcode = '22023';
          end if;
          if (select count(*) from %1$I.walkthrough_guest_links l
               where l.walkthrough_id = p_walkthrough_id
                 and l.revoked_at is null and l.expires_at > now()) >= 20 then
            raise exception 'This walkthrough has 20 live guest links; turn one off first' using errcode = '22023';
          end if;
          -- 244 random bits; only its SHA-256 is kept.
          v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
          insert into %1$I.walkthrough_guest_links (walkthrough_id, created_by, role, token_hash, expires_at)
          values (p_walkthrough_id, v_uid, 'editor',
                  encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), now() + v_interval)
          returning * into v_row;
          return query select v_row.id, v_token, v_row.role, v_row.expires_at;
        end;
        $fn$;

        create or replace function %1$I.redeem_walkthrough_guest_link(p_token text, p_name text)
        returns table (walkthrough_id uuid, walkthrough_name text, role text, expires_at timestamptz)
        language plpgsql
        volatile
        security definer
        set search_path = pg_catalog, %1$I, %2$I, extensions
        as $fn$
        #variable_conflict use_column
        declare
          v_uid uuid := auth.uid();
          v_link %1$I.walkthrough_guest_links;
          v_name text := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
        begin
          if v_uid is null then
            raise exception 'Not signed in' using errcode = '42501';
          end if;
          if char_length(v_name) not between 1 and 60 then
            raise exception 'Type a name of 1 to 60 letters' using errcode = '22023';
          end if;
          select * into v_link from %1$I.walkthrough_guest_links l
           where l.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
             and l.revoked_at is null
             and l.expires_at > now()
           for update;
          if v_link.id is null then
            raise exception 'This guest link has ended or was turned off' using errcode = '42501';
          end if;
          if (select count(*) from %1$I.walkthrough_guests g
               where g.link_id = v_link.id and g.user_id <> v_uid) >= v_link.max_guests then
            raise exception 'This guest link is full' using errcode = '42501';
          end if;
          insert into %1$I.walkthrough_guests (link_id, walkthrough_id, user_id, display_name)
          values (v_link.id, v_link.walkthrough_id, v_uid, v_name)
          on conflict (link_id, user_id) do update set display_name = excluded.display_name;
          update %1$I.walkthrough_guest_links
             set use_count = use_count + 1, last_used_at = now()
           where id = v_link.id;
          -- A guest session's name is the one they typed (comments and history show it).
          if %2$I.is_guest_session() then
            update %1$I.profiles set display_name = v_name, updated_at = now()
             where id = v_uid;
          end if;
          return query
          select w.id, w.name::text, v_link.role, v_link.expires_at
          from %1$I.walkthroughs w where w.id = v_link.walkthrough_id;
        end;
        $fn$;

        revoke all on function %1$I.create_walkthrough_guest_link(uuid, text) from public, anon;
        revoke all on function %1$I.redeem_walkthrough_guest_link(text, text) from public, anon;
        grant execute on function %1$I.create_walkthrough_guest_link(uuid, text) to authenticated;
        grant execute on function %1$I.redeem_walkthrough_guest_link(text, text) to authenticated;
      $ddl$, app_schema, helper_schema);
    end if;
  end loop;
end;
$migration$;
