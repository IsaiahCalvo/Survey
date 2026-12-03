-- Walkthru invites by email (schema walkthru).
--
-- Walkthru's Share dialog had an "Invite by email" box that only wrote a
-- `walkthrough_shares` row: no email went out, the owner never saw the
-- invite again, and the invitee opened a full editor whose every change
-- failed (Walkthru #645). This makes an invite a real grant, the same way
-- Survey's document invites work:
--   - an invite is Viewer or Editor (`role`);
--   - the owner sees when it was last sent and whether the person has opened
--     it (`last_sent_at`, `send_count`, `accepted_at`);
--   - the invitee claims their invites once signed in with the invited email
--     (`walkthru.claim_my_walkthrough_shares()`), which ties the row to their
--     account;
--   - `walkthru.current_user_walkthrough_share_role(uuid)` tells the app
--     whether the signed-in person reaches a walk through an invite, and as
--     what;
--   - an Editor invite writes like a Company member: both write checks
--     (`user_can_write_walkthrough` and `lock_actor_walkthrough_write_access`)
--     accept a live, claimed Editor invite. A Viewer invite still only reads.
--
--   - an invite not yet opened ends after 7 days (`expires_at`), as in
--     Survey; sending it again renews it. Once the person has opened it,
--     access lasts until the owner removes it;
--   - Survey's send-email builds a Walkthru invite email only from an invite
--     the signed-in sender manages (`walkthru.walkthrough_invite_mail`,
--     `walkthru.organization_invite_mail`), never from what the caller sends.
--
-- Read access: `current_user_has_active_walkthrough_share` lets the invited
-- email read the walk, now only while the invite is live.
--
-- Companion to the Walkthru repo's
-- `supabase/migrations/20261203060000_walkthrough_invites.sql`. Live
-- Walkthru runs on Survey's database in schema `walkthru`, so migrations in
-- the Walkthru repo never reach live on their own.
--
-- A database without schema `walkthru` skips this file cleanly. Every step
-- can run twice.
begin;

do $walkthru_walkthrough_invites$
begin
  if to_regnamespace('walkthru') is null
     or to_regnamespace('walkthru_private') is null
     or to_regclass('walkthru.walkthroughs') is null
     or to_regclass('walkthru.walkthrough_shares') is null
     or to_regclass('walkthru.organization_members') is null
     or to_regclass('walkthru.organizations') is null
     or to_regclass('walkthru.organization_invites') is null
     or to_regprocedure('walkthru_private.can_manage_org(uuid)') is null
     or to_regprocedure('walkthru_private.current_user_can_manage_walkthrough(uuid)') is null
     or to_regclass('walkthru.walkthrough_guests') is null
     or to_regclass('walkthru.walkthrough_guest_links') is null
     or to_regprocedure('walkthru_private.user_has_live_guest_grant(uuid,uuid)') is null then
    raise notice 'Walkthru invites skipped: schema walkthru is not in this database';
    return;
  end if;

  alter table walkthru.walkthrough_shares
    add column if not exists last_sent_at timestamptz,
    add column if not exists send_count integer not null default 0,
    add column if not exists accepted_at timestamptz,
    add column if not exists expires_at timestamptz;

  -- New invites end after 7 days unless opened. Open invites already on file
  -- get a fresh 7 days rather than ending at once.
  alter table walkthru.walkthrough_shares
    alter column expires_at set default (now() + interval '7 days');
  update walkthru.walkthrough_shares
  set expires_at = now() + interval '7 days'
  where expires_at is null
    and revoked_at is null
    and invitee_user_id is null
    and accepted_at is null;

  alter table walkthru.walkthrough_shares
    drop constraint if exists walkthrough_shares_role_check;
  alter table walkthru.walkthrough_shares
    add constraint walkthrough_shares_role_check
    check (role in ('viewer', 'editor'));

  execute $sql$
create or replace function walkthru_private.user_has_walkthrough_edit_invite(
  p_user_id uuid,
  p_walkthrough_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, walkthru
as $fn$
  select p_user_id is not null
    and p_walkthrough_id is not null
    and exists (
      select 1
      from walkthru.walkthrough_shares s
      where s.walkthrough_id = p_walkthrough_id
        and s.invitee_user_id = p_user_id
        and s.role = 'editor'
        and s.revoked_at is null
    );
$fn$;

revoke all on function walkthru_private.user_has_walkthrough_edit_invite(uuid, uuid)
  from public, anon, authenticated;

create or replace function walkthru_private.user_can_write_walkthrough(
  p_user_id uuid,
  p_walkthrough_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, walkthru
as $fn$
  select p_user_id is not null
    and p_walkthrough_id is not null
    and exists (
      select 1
      from walkthru.walkthroughs w
      where w.id = p_walkthrough_id
        and w.deleted_at is null
        and (
          (w.organization_id is null and w.owner_id = p_user_id)
          or (w.organization_id is not null and exists (
            select 1
            from walkthru.organization_members m
            where m.organization_id = w.organization_id
              and m.user_id = p_user_id
              and m.status = 'active'
          ))
          or walkthru_private.user_has_live_guest_grant(p_user_id, w.id)
          or walkthru_private.user_has_walkthrough_edit_invite(p_user_id, w.id)
        )
    );
$fn$;

create or replace function walkthru_private.lock_actor_walkthrough_write_access(
  p_actor_id uuid,
  p_walkthrough_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, walkthru, walkthru_private, pg_temp
as $fn$
declare
  v_owner_id uuid;
  v_organization_id uuid;
begin
  select w.owner_id, w.organization_id
    into v_owner_id, v_organization_id
  from walkthru.walkthroughs w
  where w.id = p_walkthrough_id and w.deleted_at is null
  for share;
  if not found then
    raise exception 'walkthrough write authorization failed'
      using errcode = '42501';
  end if;

  -- A live guest of this walkthrough writes like a member; the link row is
  -- locked so turning it off waits for this write.
  perform 1
  from walkthru.walkthrough_guests g
  join walkthru.walkthrough_guest_links l on l.id = g.link_id
  where g.user_id = p_actor_id
    and g.walkthrough_id = p_walkthrough_id
    and l.walkthrough_id = p_walkthrough_id
    and l.revoked_at is null
    and l.expires_at > now()
  for share of l;
  if found then
    return v_organization_id;
  end if;

  -- A live Editor invite writes like a member too; the invite row is locked
  -- so removing it or making it Viewer waits for this write.
  perform 1
  from walkthru.walkthrough_shares s
  where s.walkthrough_id = p_walkthrough_id
    and s.invitee_user_id = p_actor_id
    and s.role = 'editor'
    and s.revoked_at is null
  for share of s;
  if found then
    return v_organization_id;
  end if;

  if v_organization_id is null then
    if v_owner_id is distinct from p_actor_id then
      raise exception 'walkthrough write authorization failed'
        using errcode = '42501';
    end if;
  else
    perform 1
    from walkthru.organization_members m
    where m.organization_id = v_organization_id
      and m.user_id = p_actor_id
      and m.status = 'active'
    for share;
    if not found then
      raise exception 'walkthrough write authorization failed'
        using errcode = '42501';
    end if;
  end if;

  return v_organization_id;
end;
$fn$;

-- Keep Walkthru's manager guard for both share tables. The claim RPC can
-- complete only this one row transition, and direct updates still use RLS.
create or replace function walkthru_private.enforce_share_owner_owns_walkthrough()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, walkthru, walkthru_private, pg_temp
as $fn$
declare
  v_actor_id uuid := (select auth.uid());
begin
  if walkthru_private.is_trusted_audio_server_request() then
    return new;
  end if;
  if exists (
    select 1 from walkthru_private.walkthrough_upload_scaffolds pending
    where pending.walkthrough_id = new.walkthrough_id
      and pending.status = 'pending'
  ) then
    raise exception 'pending upload scaffold is server-managed'
      using errcode = '42501';
  end if;
  if v_actor_id is null
     or not walkthru_private.user_can_manage_walkthrough(v_actor_id, new.walkthrough_id) then
    if tg_op = 'UPDATE' and tg_relid = 'walkthru.walkthrough_shares'::regclass then
      if old.invitee_user_id is null
         and old.accepted_at is null
         and old.revoked_at is null
         and old.expires_at > now()
         and new.invitee_user_id = v_actor_id
         and new.accepted_at = now()
         and (to_jsonb(new) - array['invitee_user_id', 'accepted_at'])
             = (to_jsonb(old) - array['invitee_user_id', 'accepted_at'])
         and exists (
           select 1 from auth.users u
           where u.id = v_actor_id
             and u.email_confirmed_at is not null
             and lower(u.email::text) = lower(old.invitee_email::text)
             and lower(u.email::text) = lower(auth.jwt() ->> 'email')
         )
         and exists (
           select 1 from walkthru.walkthroughs w
           where w.id = old.walkthrough_id and w.deleted_at is null
         ) then
        return new;
      end if;
    end if;
    raise exception 'actor cannot manage walkthrough sharing' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.owner_id is distinct from v_actor_id then
      raise exception 'share owner must match actor' using errcode = '42501';
    end if;
  elsif new.id is distinct from old.id
     or new.walkthrough_id is distinct from old.walkthrough_id
     or new.owner_id is distinct from old.owner_id then
    raise exception 'share identity is immutable' using errcode = '42501';
  end if;

  return new;
end;
$fn$;

revoke all on function walkthru_private.enforce_share_owner_owns_walkthrough()
  from public, anon, authenticated;

create or replace function walkthru.claim_my_walkthrough_shares()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_user_id uuid := auth.uid();
  v_email text := lower(nullif(auth.jwt() ->> 'email', ''));
  v_count integer := 0;
begin
  if v_user_id is null or v_email is null then
    return 0;
  end if;
  -- Only a confirmed email can claim an invite sent to it.
  if not exists (
    select 1 from auth.users u
    where u.id = v_user_id
      and lower(u.email::text) = v_email
      and u.email_confirmed_at is not null
  ) then
    return 0;
  end if;

  update walkthru.walkthrough_shares s
  set invitee_user_id = v_user_id,
      accepted_at = now()
  where s.revoked_at is null
    and lower(s.invitee_email::text) = v_email
    and s.invitee_user_id is null
    and s.accepted_at is null
    and s.expires_at > now()
    and exists (
      select 1 from walkthru.walkthroughs w
      where w.id = s.walkthrough_id and w.deleted_at is null
    );
  get diagnostics v_count = row_count;
  return v_count;
end;
$fn$;

revoke all on function walkthru.claim_my_walkthrough_shares() from public, anon;
grant execute on function walkthru.claim_my_walkthrough_shares() to authenticated;

create or replace function walkthru.current_user_walkthrough_share_role(
  p_walkthrough_id uuid
)
returns text
language sql
stable
security definer
set search_path = ''
as $fn$
  select case
      when bool_or(s.role = 'editor' and s.invitee_user_id = auth.uid()) then 'editor'
      when count(*) > 0 then 'viewer'
      else null
    end
  from walkthru.walkthrough_shares s
  join walkthru.walkthroughs w on w.id = s.walkthrough_id
  where s.walkthrough_id = p_walkthrough_id
    and w.deleted_at is null
    and s.revoked_at is null
    and auth.uid() is not null
    and (
      s.invitee_user_id = auth.uid()
      or (
        s.invitee_user_id is null
        and lower(s.invitee_email::text) = lower(auth.jwt() ->> 'email')
        and coalesce(s.expires_at, '-infinity'::timestamptz) > now()
      )
    );
$fn$;

revoke all on function walkthru.current_user_walkthrough_share_role(uuid) from public, anon;
grant execute on function walkthru.current_user_walkthrough_share_role(uuid) to authenticated;

-- Read access through an invite: a claimed invite, or an open one to the
-- caller's email that has not ended.
create or replace function walkthru_private.current_user_has_active_walkthrough_share(
  p_walkthrough_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, walkthru
as $fn$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from walkthru.walkthrough_shares s
      join walkthru.walkthroughs w on w.id = s.walkthrough_id
      where s.walkthrough_id = p_walkthrough_id
        and w.deleted_at is null
        and s.revoked_at is null
        and (
          s.invitee_user_id = (select auth.uid())
          or (
            s.invitee_user_id is null
            and lower(s.invitee_email::text) = lower((select auth.jwt() ->> 'email'))
            and coalesce(s.expires_at, '-infinity'::timestamptz) > now()
          )
        )
    );
$fn$;

-- What Survey's send-email may put in a Walkthru invite email: the invite's
-- own address, walk and access, and only for someone who manages that walk.
-- Seeing the row is not enough (the invited person can see their own).
create or replace function walkthru.walkthrough_invite_mail(p_invite_id uuid)
returns table (invitee_email text, walkthrough_id uuid, walkthrough_name text, role text)
language sql
stable
security definer
set search_path = pg_catalog, walkthru, walkthru_private
as $fn$
  select lower(s.invitee_email::text), w.id, w.name, s.role
  from walkthru.walkthrough_shares s
  join walkthru.walkthroughs w on w.id = s.walkthrough_id
  where s.id = p_invite_id
    and s.revoked_at is null
    and w.deleted_at is null
    and (select auth.uid()) is not null
    and walkthru_private.current_user_can_manage_walkthrough(w.id);
$fn$;

revoke all on function walkthru.walkthrough_invite_mail(uuid) from public, anon;
grant execute on function walkthru.walkthrough_invite_mail(uuid) to authenticated;

-- The same for a Company invite: only an owner or admin of that Company, and
-- only while the invite is open.
create or replace function walkthru.organization_invite_mail(p_invite_id uuid)
returns table (invited_email text, organization_name text, role text, token text, expires_at timestamptz)
language sql
stable
security definer
set search_path = pg_catalog, walkthru, walkthru_private
as $fn$
  select lower(i.invited_email::text), o.name, i.role, i.token, i.expires_at
  from walkthru.organization_invites i
  join walkthru.organizations o on o.id = i.organization_id
  where i.id = p_invite_id
    and i.status = 'pending'
    and i.expires_at > now()
    and (select auth.uid()) is not null
    and walkthru_private.can_manage_org(i.organization_id);
$fn$;

revoke all on function walkthru.organization_invite_mail(uuid) from public, anon;
grant execute on function walkthru.organization_invite_mail(uuid) to authenticated;

comment on function walkthru.walkthrough_invite_mail(uuid) is
  'Walkthru invites: the invite email''s contents, for a manager of the walk only.';
comment on function walkthru.organization_invite_mail(uuid) is
  'Walkthru Company invites: the invite email''s contents, for an owner or admin only.';

comment on function walkthru.claim_my_walkthrough_shares() is
  'Walkthru invites: ties live, unexpired invites sent to the caller''s confirmed email to their account.';
comment on function walkthru.current_user_walkthrough_share_role(uuid) is
  'Walkthru invites: viewer or editor when the caller reaches the walk through an invite, else null. Editor needs a claimed invite.';
  $sql$;
end
$walkthru_walkthrough_invites$;

notify pgrst, 'reload schema';

commit;
