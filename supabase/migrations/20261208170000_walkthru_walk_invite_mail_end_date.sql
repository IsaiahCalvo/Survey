-- Walkthru walk invite email: say when the invite ends.
--
-- An unopened walk invite ends after 7 days (`walkthrough_shares.expires_at`,
-- 20261203100000), but the email never said so: `walkthrough_invite_mail`
-- did not hand back the end date (invites retest, Dec 8). Survey's document
-- invite and Walkthru's Company invite emails already print theirs.
--
-- This adds `expires_at` to what the function returns. It is null once the
-- person has opened the invite, since an opened invite lasts until the owner
-- removes it. The guard (only a manager of the walk, only a live invite) is
-- unchanged. Postgres can't add a column to a function's result in place, so
-- the function is dropped and made again in the same transaction.
--
-- A database without schema `walkthru` skips this file cleanly. Every step
-- can run twice.
begin;

do $walkthru_walk_invite_mail_end$
begin
  if to_regnamespace('walkthru') is null
     or to_regnamespace('walkthru_private') is null
     or to_regclass('walkthru.walkthroughs') is null
     or to_regclass('walkthru.walkthrough_shares') is null
     or to_regprocedure('walkthru_private.current_user_can_manage_walkthrough(uuid)') is null then
    raise notice 'Walk invite mail end date skipped: schema walkthru is not in this database';
    return;
  end if;

  execute $sql$
drop function if exists walkthru.walkthrough_invite_mail(uuid);

create function walkthru.walkthrough_invite_mail(p_invite_id uuid)
returns table (invitee_email text, walkthrough_id uuid, walkthrough_name text, role text, expires_at timestamptz)
language sql
stable
security definer
set search_path = pg_catalog, walkthru, walkthru_private
as $fn$
  select lower(s.invitee_email::text), w.id, w.name, s.role,
         case when s.accepted_at is null then s.expires_at end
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

comment on function walkthru.walkthrough_invite_mail(uuid) is
  'Walkthru invites: the invite email''s contents, for a manager of the walk only. expires_at is null once the invite is opened.';
  $sql$;
end
$walkthru_walk_invite_mail_end$;

notify pgrst, 'reload schema';

commit;
