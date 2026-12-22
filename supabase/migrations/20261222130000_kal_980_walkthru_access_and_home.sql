-- KAL-980: Walkthru's access checks and Home list, for about a ninth of the work.
--
-- 1. Row security asks "may this person open this walk" once per row. The
--    checks were SQL functions, which Postgres plans again in every query that
--    calls them. The same rules as PL/pgSQL keep their plan for the session
--    and look at the owner before anything else. Nobody gains or loses access.
-- 2. get_walkthrough_home_summary asked that question for every walk of every
--    customer, then again for each floor, Node, note, photo and recording it
--    counted. It now starts from the walks this person could have (their own,
--    their companies', the ones shared with them), asks once per walk, and
--    counts. A walk's rows are open to exactly the people who can open the
--    walk, so the counts are the same.
--
-- The shared suite keeps Walkthru's tables in walkthru; local Walkthru uses
-- public. A database with neither skips this. The file can run twice. If a
-- check here is not the text this file was written from, someone changed the
-- rules since: nothing is replaced and a notice says so.
do $kal_980$
declare
  target record;
  checks_sql constant text := $sql$
create or replace function walkthru_private.user_can_access_pending_walkthrough(p_user_id uuid, p_walkthrough_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $function$
begin
  if p_user_id is null or p_walkthrough_id is null then return false; end if;
  return not exists (
    select 1 from walkthru_private.walkthrough_upload_scaffolds scaffold
     where scaffold.walkthrough_id = p_walkthrough_id
       and scaffold.status = 'pending'
       and scaffold.actor_id is distinct from p_user_id
  );
end;
$function$;

create or replace function walkthru_private.user_has_live_guest_grant(p_user_id uuid, p_walkthrough_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $function$
begin
  if p_user_id is null or p_walkthrough_id is null then return false; end if;
  return exists (
    select 1
      from walkthru.walkthrough_guests g
      join walkthru.walkthrough_guest_links l on l.id = g.link_id
     where g.user_id = p_user_id
       and g.walkthrough_id = p_walkthrough_id
       and l.walkthrough_id = p_walkthrough_id
       and l.revoked_at is null
       and l.expires_at > now()
  );
end;
$function$;

create or replace function walkthru_private.user_has_walkthrough_edit_invite(p_user_id uuid, p_walkthrough_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $function$
begin
  if p_user_id is null or p_walkthrough_id is null then return false; end if;
  return exists (
    select 1 from walkthru.walkthrough_shares s
     where s.walkthrough_id = p_walkthrough_id
       and s.invitee_user_id = p_user_id
       and s.role = 'editor'
       and s.revoked_at is null
  );
end;
$function$;

create or replace function walkthru_private.current_user_has_active_walkthrough_share(p_walkthrough_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return false; end if;
  return exists (
    select 1
      from walkthru.walkthrough_shares s
      join walkthru.walkthroughs w on w.id = s.walkthrough_id
     where s.walkthrough_id = p_walkthrough_id
       and w.deleted_at is null
       and s.revoked_at is null
       and (
         s.invitee_user_id = v_uid
         or (
           s.invitee_user_id is null
           and s.expires_at > now()
           and exists (
             select 1 from auth.users u
              where u.id = v_uid
                and u.email_confirmed_at is not null
                and lower(u.email::text) = lower(auth.jwt() ->> 'email')
                and lower(u.email::text) = lower(s.invitee_email::text)
           )
         )
       )
  );
end;
$function$;

create or replace function walkthru_private.user_can_read_walkthrough(p_user_id uuid, p_walkthrough_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $function$
declare
  v_owner uuid;
  v_organization uuid;
begin
  if p_user_id is null or p_walkthrough_id is null then return false; end if;
  select w.owner_id, w.organization_id into v_owner, v_organization
    from walkthru.walkthroughs w
   where w.id = p_walkthrough_id and w.deleted_at is null;
  if not found then return false; end if;
  if (v_organization is null and v_owner = p_user_id)
     or (v_organization is not null and exists (
       select 1 from walkthru.organization_members m
        where m.organization_id = v_organization
          and m.user_id = p_user_id
          and m.status = 'active'
     ))
     or (p_user_id = auth.uid()
         and walkthru_private.current_user_has_active_walkthrough_share(p_walkthrough_id))
     or walkthru_private.user_has_live_guest_grant(p_user_id, p_walkthrough_id)
  then
    return walkthru_private.user_can_access_pending_walkthrough(p_user_id, p_walkthrough_id);
  end if;
  return false;
end;
$function$;

create or replace function walkthru_private.user_can_write_walkthrough(p_user_id uuid, p_walkthrough_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $function$
declare
  v_owner uuid;
  v_organization uuid;
begin
  if p_user_id is null or p_walkthrough_id is null then return false; end if;
  select w.owner_id, w.organization_id into v_owner, v_organization
    from walkthru.walkthroughs w
   where w.id = p_walkthrough_id and w.deleted_at is null;
  if not found then return false; end if;
  return coalesce(
    (v_organization is null and v_owner = p_user_id)
    or (v_organization is not null and exists (
      select 1 from walkthru.organization_members m
       where m.organization_id = v_organization
         and m.user_id = p_user_id
         and m.status = 'active'
    ))
    or walkthru_private.user_has_live_guest_grant(p_user_id, p_walkthrough_id)
    or walkthru_private.user_has_walkthrough_edit_invite(p_user_id, p_walkthrough_id), false);
end;
$function$;

create or replace function walkthru_private.current_user_can_read_walkthrough(p_walkthrough_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $function$
begin
  return walkthru_private.user_can_read_walkthrough(auth.uid(), p_walkthrough_id);
end;
$function$;

create or replace function walkthru_private.current_user_can_write_walkthrough(p_walkthrough_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $function$
declare
  v_uid uuid := auth.uid();
begin
  return walkthru_private.user_can_write_walkthrough(v_uid, p_walkthrough_id)
     and walkthru_private.user_can_access_pending_walkthrough(v_uid, p_walkthrough_id);
end;
$function$;

create or replace function walkthru_private.current_user_walkthrough_candidates()
returns setof uuid language plpgsql stable security definer set search_path = '' as $function$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(auth.jwt() ->> 'email');
begin
  -- Every walk the read check could say yes to, and some it will turn down.
  if v_uid is null then return; end if;
  return query
    select w.id from walkthru.walkthroughs w where w.owner_id = v_uid
    union
    select w.id
      from walkthru.organization_members m
      join walkthru.walkthroughs w on w.organization_id = m.organization_id
     where m.user_id = v_uid and m.status = 'active'
    union
    select s.walkthrough_id from walkthru.walkthrough_shares s
     where s.invitee_user_id = v_uid and s.revoked_at is null
    union
    select s.walkthrough_id from walkthru.walkthrough_shares s
     where s.invitee_user_id is null and s.revoked_at is null
       and lower(s.invitee_email::text) = v_email
    union
    select g.walkthrough_id from walkthru.walkthrough_guests g where g.user_id = v_uid;
end;
$function$;
revoke all on function walkthru_private.current_user_walkthrough_candidates() from public;
$sql$;
  wrapper_sql constant text := $sql$
create or replace function walkthru.get_walkthrough_home_summary(p_limit integer default 51, p_before_updated_at timestamptz default null, p_before_id uuid default null)
%s
language sql stable set search_path = '' as $function$
  select * from walkthru_private.walkthrough_home_summary(p_limit, p_before_updated_at, p_before_id);
$function$;
$sql$;
  visible constant text := 'where w.deleted_at is null';
  changed text;
  summary_sql text;
begin
  for target in
    select main, helper
    from (values ('walkthru', 'walkthru_private'), ('public', 'private')) as s(main, helper)
    where to_regclass(format('%I.walkthroughs', main)) is not null
      and to_regprocedure(format('%I.user_can_read_walkthrough(uuid,uuid)', helper)) is not null
      and to_regprocedure(format('%I.user_has_walkthrough_edit_invite(uuid,uuid)', helper)) is not null
      and to_regprocedure(format('%I.get_walkthrough_home_summary(integer,timestamptz,uuid)', main)) is not null
  loop
    if to_regprocedure(format('%I.current_user_walkthrough_candidates()', target.helper)) is not null then
      continue;
    end if;

    select string_agg(checked.name, ', ') into changed
    from (values
        ('user_can_access_pending_walkthrough', 'uuid,uuid', '2e6fb8a3f8c01601702a768015446fb8'),
        ('user_has_live_guest_grant', 'uuid,uuid', '29186fb3c95a95afbc2631ba6dba709b'),
        ('user_has_walkthrough_edit_invite', 'uuid,uuid', '3bc41bd899fdd5b7a03fc697ad6f9b1c'),
        ('current_user_has_active_walkthrough_share', 'uuid', 'aeb85c42083cd3373172a4d2cfd5930d'),
        ('user_can_read_walkthrough', 'uuid,uuid', '0b7fa29c1c0dc85da8336c82941877c7'),
        ('user_can_write_walkthrough', 'uuid,uuid', '0eaf78fda6053617f997cdeaeafccfcb'),
        ('current_user_can_read_walkthrough', 'uuid', 'd1db84b4fde3b9c67920283ec3969903'),
        ('current_user_can_write_walkthrough', 'uuid', 'ba5bb8937c0bd0c80a855fe9c643014d')
      ) as checked(name, args, known)
    where known is distinct from (
      select md5(lower(regexp_replace(replace(replace(p.prosrc,
          target.helper || '.', 'private.'), target.main || '.', 'public.'), '\s+', '', 'g')))
      from pg_proc p
      where p.oid = to_regprocedure(format('%I.%I(%s)', target.helper, checked.name, checked.args))
    );
    if changed is not null then
      raise notice 'KAL-980 left schema % alone: % changed since this file was written', target.main, changed;
      continue;
    end if;

    -- The list below lets in who that one policy lets in, and nobody else.
    if exists (
      select 1 from pg_policies
      where schemaname = target.main and tablename = 'walkthroughs'
        and cmd in ('SELECT', 'ALL') and policyname <> 'walkthroughs_canonical_read'
    ) then
      raise notice 'KAL-980 left schema % alone: walkthroughs has another read policy', target.main;
      continue;
    end if;

    summary_sql := pg_get_functiondef(
      format('%I.get_walkthrough_home_summary(integer,timestamptz,uuid)', target.main)::regprocedure
    );
    if (length(summary_sql) - length(replace(summary_sql, visible, ''))) / length(visible) <> 1
       or position(E'\n SET search_path' in summary_sql) = 0 then
      raise notice 'KAL-980 left schema % alone: get_walkthrough_home_summary reads differently', target.main;
      continue;
    end if;

    execute replace(replace(checks_sql, 'walkthru_private.', target.helper || '.'), 'walkthru.', target.main || '.');

    summary_sql := replace(summary_sql,
      format('FUNCTION %I.get_walkthrough_home_summary(', target.main),
      format('FUNCTION %I.walkthrough_home_summary(', target.helper));
    summary_sql := replace(summary_sql, E'\n SET search_path', E'\n SECURITY DEFINER\n SET search_path');
    summary_sql := replace(summary_sql, visible, visible || format(
      E'\n      and w.id in (select %1$I.current_user_walkthrough_candidates())'
      || E'\n      and %1$I.current_user_can_read_walkthrough(w.id)', target.helper));
    execute summary_sql;
    execute format('revoke all on function %I.walkthrough_home_summary(integer,timestamptz,uuid) from public, anon', target.helper);
    execute format('grant execute on function %I.walkthrough_home_summary(integer,timestamptz,uuid) to authenticated, service_role', target.helper);

    execute format(
      replace(replace(wrapper_sql, 'walkthru_private.', target.helper || '.'), 'walkthru.', target.main || '.'),
      substring(summary_sql from 'RETURNS TABLE\([^\n]*\)'));
  end loop;
end
$kal_980$;
