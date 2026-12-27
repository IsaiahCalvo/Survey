-- Only a project's or template's owner can put it in Archive, or change when
-- Archive empties it.
--
-- The app has always kept Archive and Restore for the owner, and the
-- archive_project / archive_template functions check it. The tables did not:
-- an Editor may update the row (name, description, cover), so a direct call
-- could also set the archive columns, hiding the owner's project from
-- everyone or dating it in the past, which has the nightly sweep delete it.
-- Rename, description and cover stay open to an Editor, as "What can each
-- role do?" says. Adds one function and two triggers; no row is changed.
begin;
set local lock_timeout = '5s';

create or replace function public.keep_archive_for_owner()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  -- The sweep, plan changes and support run with no user or as service_role.
  if (select auth.role()) in ('authenticated', 'anon')
     and old.user_id is distinct from (select auth.uid()) then
    raise exception 'only_the_owner_can_archive' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

revoke all on function public.keep_archive_for_owner() from public, anon, authenticated;

drop trigger if exists projects_keep_archive_for_owner on public.projects;
create trigger projects_keep_archive_for_owner
  before update on public.projects
  for each row
  when (old.user_archived_at is distinct from new.user_archived_at
    or old.user_archive_expires_at is distinct from new.user_archive_expires_at
    or old.user_archived_by is distinct from new.user_archived_by
    or old.archive_group_id is distinct from new.archive_group_id
    or old.archived is distinct from new.archived
    or old.archived_by_downgrade is distinct from new.archived_by_downgrade)
  execute function public.keep_archive_for_owner();

drop trigger if exists templates_keep_archive_for_owner on public.templates;
create trigger templates_keep_archive_for_owner
  before update on public.templates
  for each row
  when (old.user_archived_at is distinct from new.user_archived_at
    or old.user_archive_expires_at is distinct from new.user_archive_expires_at
    or old.user_archived_by is distinct from new.user_archived_by
    or old.archive_group_id is distinct from new.archive_group_id)
  execute function public.keep_archive_for_owner();

commit;
