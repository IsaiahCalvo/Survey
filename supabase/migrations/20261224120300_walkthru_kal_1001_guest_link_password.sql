-- Walkthru (schema walkthru), KAL-1001 E42: an optional password on a guest
-- link, as Survey's (20261115192000_guest_link_password.sql, KAL-401).
--
-- Walkthru has two kinds of guest link: a view link (share_links, read by the
-- server alone) and an edit link (walkthrough_guest_links). Both take a
-- password of 4 to 128 characters. Only a salted SHA-256 is kept, in a table
-- of its own that no person can read. Five wrong tries by one visitor, or 20 by
-- everyone, within 15 minutes lock the link for that window. An edit guest who
-- already came in keeps their access.
--
-- An edit link also lets 50 people in again, as Survey's guest links do. It
-- let one in since 20261204030100, while Share said "Anyone with this link".
-- Links that still work get the same, so the words they were shared with hold.
--
-- Everything here is added. redeem_walkthrough_guest_link keeps its name, its
-- arguments and its answer; it now refuses a link with a password, so the
-- password can't be skipped by calling it.
--
-- The app works before this file is in the database: it finds the functions
-- missing and opens links as today. A link made with a password is turned
-- off again and the owner told, never handed out open.
--
-- To roll back, in this order:
--   1. Turn off every link with a password first, or it opens to anyone who
--      has the address:
--      update walkthru.share_links set revoked_at = now() where revoked_at is null
--        and id in (select link_id from walkthru.walkthrough_link_passwords);
--      update walkthru.walkthrough_guest_links set revoked_at = now() where revoked_at is null
--        and id in (select link_id from walkthru.walkthrough_link_passwords);
--   2. Run 20261204030100_guest_link_redemption_cap.sql again (it is written to
--      be run twice): it puts the old redeem_walkthrough_guest_link back.
--   3. drop function walkthru.redeem_walkthrough_guest_link_checked(text, text, text);
--      drop function walkthru.open_share_link(text, text, text, text);
--      drop function walkthru.walkthrough_links_with_password(uuid);
--      drop function walkthru.set_walkthrough_link_password(uuid, text);
--      drop function walkthru_private.join_walkthrough_guest_link(text, text);
--      drop function walkthru_private.try_walkthrough_link_password(uuid, text, text);
--      drop function walkthru_private.walkthrough_link_password_hash(text, text);
--      drop table walkthru.walkthrough_link_password_attempts;
--      drop table walkthru.walkthrough_link_passwords;
do $migration$
declare
  app_schema text;
  helper_schema text;
begin
  -- Walkthru's own repo builds the tables in public; production has walkthru.
  foreach app_schema in array array['public', 'walkthru'] loop
    helper_schema := case when app_schema = 'public' then 'private' else 'walkthru_private' end;
    if to_regclass(format('%I.walkthrough_guest_links', app_schema)) is null
       or to_regclass(format('%I.share_links', app_schema)) is null then
      continue;
    end if;

    execute format($ddl$
      alter table %1$I.walkthrough_guest_links alter column max_guests set default 50;
      update %1$I.walkthrough_guest_links set max_guests = 50
       where max_guests = 1 and revoked_at is null and expires_at > now();

      create table if not exists %1$I.walkthrough_link_passwords (
        -- An id of share_links or of walkthrough_guest_links; both are uuids of their own.
        link_id uuid primary key,
        walkthrough_id uuid not null references %1$I.walkthroughs(id) on delete cascade,
        password_salt text not null,
        password_hash text not null check (password_hash ~ '^[0-9a-f]{64}$'),
        set_at timestamptz not null default now()
      );
      create index if not exists walkthrough_link_passwords_walkthrough_idx
        on %1$I.walkthrough_link_passwords (walkthrough_id);

      create table if not exists %1$I.walkthrough_link_password_attempts (
        id bigint generated always as identity primary key,
        link_id uuid not null references %1$I.walkthrough_link_passwords(link_id) on delete cascade,
        -- The guest's user id, or a one-way hash of a viewer's address.
        visitor text not null,
        at timestamptz not null default now()
      );
      create index if not exists walkthrough_link_password_attempts_link_at
        on %1$I.walkthrough_link_password_attempts (link_id, at desc);

      alter table %1$I.walkthrough_link_passwords enable row level security;
      alter table %1$I.walkthrough_link_password_attempts enable row level security;
      revoke all on table %1$I.walkthrough_link_passwords from public, anon, authenticated;
      revoke all on table %1$I.walkthrough_link_password_attempts from public, anon, authenticated;
      grant all on table %1$I.walkthrough_link_passwords to service_role;
      grant all on table %1$I.walkthrough_link_password_attempts to service_role;

      create or replace function %2$I.walkthrough_link_password_hash(p_salt text, p_password text)
      returns text
      language sql
      immutable
      set search_path = ''
      as $fn$
        select encode(sha256(convert_to(p_salt || ':' || coalesce(p_password, ''), 'UTF8')), 'hex');
      $fn$;
      revoke all on function %2$I.walkthrough_link_password_hash(text, text) from public, anon, authenticated;

      -- 'ok' (right, or the link has none), 'password' (none given), 'wrong'
      -- (counted) or 'locked'. Answers, never an error, so a wrong try is kept.
      create or replace function %2$I.try_walkthrough_link_password(
        p_link_id uuid, p_visitor text, p_password text
      )
      returns text
      language plpgsql
      volatile
      security definer
      set search_path = pg_catalog, %1$I, %2$I
      as $fn$
      declare
        v_row %1$I.walkthrough_link_passwords;
      begin
        -- Locked, so tries at the same moment are counted one after another.
        select * into v_row from %1$I.walkthrough_link_passwords p
         where p.link_id = p_link_id for update;
        if v_row.link_id is null then return 'ok'; end if;
        if (select count(*) from %1$I.walkthrough_link_password_attempts a
             where a.link_id = p_link_id and a.visitor = p_visitor
               and a.at > now() - interval '15 minutes') >= 5
           or (select count(*) from %1$I.walkthrough_link_password_attempts a
             where a.link_id = p_link_id and a.at > now() - interval '15 minutes') >= 20 then
          return 'locked';
        end if;
        if coalesce(p_password, '') = '' then return 'password'; end if;
        if %2$I.walkthrough_link_password_hash(v_row.password_salt, p_password) <> v_row.password_hash then
          delete from %1$I.walkthrough_link_password_attempts a
           where a.link_id = p_link_id and a.at < now() - interval '1 day';
          insert into %1$I.walkthrough_link_password_attempts (link_id, visitor)
          values (p_link_id, p_visitor);
          return 'wrong';
        end if;
        return 'ok';
      end;
      $fn$;
      revoke all on function %2$I.try_walkthrough_link_password(uuid, text, text) from public, anon, authenticated;

      -- Whoever may share the walkthrough sets a link's password, or clears it
      -- with null or ''.
      create or replace function %1$I.set_walkthrough_link_password(p_link_id uuid, p_password text)
      returns boolean
      language plpgsql
      volatile
      security definer
      set search_path = pg_catalog, %1$I, %2$I
      as $fn$
      declare
        v_walkthrough uuid;
        v_salt text;
      begin
        if auth.uid() is null or %2$I.is_guest_session() then
          raise exception 'Not allowed' using errcode = '42501';
        end if;
        select walkthrough_id into v_walkthrough from (
          select l.walkthrough_id from %1$I.share_links l where l.id = p_link_id
          union all
          select g.walkthrough_id from %1$I.walkthrough_guest_links g where g.id = p_link_id
        ) link limit 1;
        if v_walkthrough is null or not %2$I.current_user_can_manage_walkthrough(v_walkthrough) then
          raise exception 'Link not found' using errcode = '42501';
        end if;
        if coalesce(p_password, '') = '' then
          delete from %1$I.walkthrough_link_passwords where link_id = p_link_id;
          return true;
        end if;
        if char_length(p_password) not between 4 and 128 then
          raise exception 'Use a password of 4 to 128 characters' using errcode = '22023';
        end if;
        v_salt := replace(gen_random_uuid()::text, '-', '');
        insert into %1$I.walkthrough_link_passwords (link_id, walkthrough_id, password_salt, password_hash)
        values (p_link_id, v_walkthrough, v_salt, %2$I.walkthrough_link_password_hash(v_salt, p_password))
        on conflict (link_id) do update
          set password_salt = excluded.password_salt, password_hash = excluded.password_hash, set_at = now();
        return true;
      end;
      $fn$;

      -- Which of a walkthrough's links have a password, for Share's list.
      create or replace function %1$I.walkthrough_links_with_password(p_walkthrough_id uuid)
      returns setof uuid
      language sql
      stable
      security definer
      set search_path = pg_catalog, %1$I, %2$I
      as $fn$
        select p.link_id from %1$I.walkthrough_link_passwords p
         where p.walkthrough_id = p_walkthrough_id
           and not %2$I.is_guest_session()
           and %2$I.current_user_can_manage_walkthrough(p_walkthrough_id);
      $fn$;

      -- A view link has no signed-in person, so Walkthru's server asks. The
      -- answer is { status: 'ok' | 'password' | 'wrong' | 'locked', pass }.
      -- "pass" proves the right password was given: the server keeps it in the
      -- viewer's own cookie and hands it back with each read. It is made from the
      -- salted hash, so it can't be worked out from the link, and it ends when
      -- the password changes. An unknown or ended link answers 'ok': the read
      -- that follows refuses it, as today.
      create or replace function %1$I.open_share_link(
        p_token text, p_password text default null, p_pass text default null, p_visitor text default null
      )
      returns jsonb
      language plpgsql
      volatile
      security definer
      set search_path = pg_catalog, %1$I, %2$I
      as $fn$
      declare
        v_hash text := encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
        v_link uuid;
        v_pass text;
        v_status text;
      begin
        select l.id into v_link from %1$I.share_links l
         where l.token_hash = v_hash and l.revoked_at is null
           and (l.expires_at is null or l.expires_at > now());
        select encode(sha256(convert_to(p.password_hash || ':' || v_hash, 'UTF8')), 'hex') into v_pass
          from %1$I.walkthrough_link_passwords p where p.link_id = v_link;
        if v_pass is null then return jsonb_build_object('status', 'ok'); end if;
        if p_pass = v_pass then return jsonb_build_object('status', 'ok', 'pass', v_pass); end if;
        if coalesce(p_password, '') = '' then return jsonb_build_object('status', 'password'); end if;
        v_status := %2$I.try_walkthrough_link_password(
          v_link,
          encode(sha256(convert_to(v_link::text || ':' || coalesce(p_visitor, ''), 'UTF8')), 'hex'),
          p_password);
        if v_status = 'ok' then return jsonb_build_object('status', 'ok', 'pass', v_pass); end if;
        return jsonb_build_object('status', v_status);
      end;
      $fn$;

      -- The body of redeem_walkthrough_guest_link as it was, for its two callers.
      create or replace function %2$I.join_walkthrough_guest_link(p_token text, p_name text)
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
      revoke all on function %2$I.join_walkthrough_guest_link(text, text) from public, anon, authenticated;

      -- The guest's side of an edit link. Answers jsonb: { status: 'ok',
      -- walkthrough_id, walkthrough_name, role, expires_at }, or { status:
      -- 'password' | 'wrong' | 'locked' }. An unknown, ended or full link is an
      -- error, the same one as before.
      create or replace function %1$I.redeem_walkthrough_guest_link_checked(
        p_token text, p_name text, p_password text default null
      )
      returns jsonb
      language plpgsql
      volatile
      security definer
      set search_path = pg_catalog, %1$I, %2$I
      as $fn$
      declare
        v_uid uuid := auth.uid();
        v_link uuid;
        v_status text;
        v_row record;
      begin
        if v_uid is null then
          raise exception 'Not signed in' using errcode = '42501';
        end if;
        select l.id into v_link from %1$I.walkthrough_guest_links l
         where l.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
           and l.revoked_at is null and l.expires_at > now();
        if v_link is not null
           and not exists (select 1 from %1$I.walkthrough_guests g where g.link_id = v_link and g.user_id = v_uid) then
          v_status := %2$I.try_walkthrough_link_password(v_link, v_uid::text, p_password);
          if v_status <> 'ok' then return jsonb_build_object('status', v_status); end if;
        end if;
        select * into v_row from %2$I.join_walkthrough_guest_link(p_token, p_name);
        return jsonb_build_object(
          'status', 'ok',
          'walkthrough_id', v_row.walkthrough_id,
          'walkthrough_name', v_row.walkthrough_name,
          'role', v_row.role,
          'expires_at', v_row.expires_at
        );
      end;
      $fn$;

      -- The old call: the same, but it refuses a link with a password (for
      -- anyone who has not come in through it already).
      create or replace function %1$I.redeem_walkthrough_guest_link(p_token text, p_name text)
      returns table (walkthrough_id uuid, walkthrough_name text, role text, expires_at timestamptz)
      language plpgsql
      volatile
      security definer
      set search_path = pg_catalog, %1$I, %2$I
      as $fn$
      #variable_conflict use_column
      begin
        if exists (
          select 1 from %1$I.walkthrough_guest_links l
          join %1$I.walkthrough_link_passwords p on p.link_id = l.id
          where l.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
            and l.revoked_at is null and l.expires_at > now()
            and not exists (select 1 from %1$I.walkthrough_guests g where g.link_id = l.id and g.user_id = auth.uid())
        ) then
          raise exception 'This guest link needs a password' using errcode = '42501';
        end if;
        return query select * from %2$I.join_walkthrough_guest_link(p_token, p_name);
      end;
      $fn$;

      revoke all on function %1$I.set_walkthrough_link_password(uuid, text) from public, anon;
      revoke all on function %1$I.walkthrough_links_with_password(uuid) from public, anon;
      revoke all on function %1$I.redeem_walkthrough_guest_link_checked(text, text, text) from public, anon;
      revoke all on function %1$I.redeem_walkthrough_guest_link(text, text) from public, anon;
      revoke all on function %1$I.open_share_link(text, text, text, text) from public, anon, authenticated;
      grant execute on function %1$I.set_walkthrough_link_password(uuid, text) to authenticated;
      grant execute on function %1$I.walkthrough_links_with_password(uuid) to authenticated;
      grant execute on function %1$I.redeem_walkthrough_guest_link_checked(text, text, text) to authenticated;
      grant execute on function %1$I.redeem_walkthrough_guest_link(text, text) to authenticated;
      grant execute on function %1$I.open_share_link(text, text, text, text) to service_role;
    $ddl$, app_schema, helper_schema);
  end loop;
end;
$migration$;

notify pgrst, 'reload schema';
