-- KAL-1001: sending something to Archive, or restoring it, is not an edit.
--
-- The update_*_updated_at triggers stamp updated_at on every update, so an
-- archive and a restore both moved "Last edited" to today. This puts the old
-- value back when user_archived_at is what changed. Triggers run in name
-- order, so zz_ puts it after them. The purge reads user_archive_expires_at
-- and is not affected. Adds only; no row is changed.
begin;
set local lock_timeout = '5s';

create or replace function public.keep_updated_at_on_archive()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := old.updated_at;
  return new;
end;
$$;

revoke all on function public.keep_updated_at_on_archive() from public, anon, authenticated;

drop trigger if exists zz_keep_updated_at_on_archive on public.documents;
create trigger zz_keep_updated_at_on_archive
  before update on public.documents
  for each row
  when (old.user_archived_at is distinct from new.user_archived_at)
  execute function public.keep_updated_at_on_archive();

drop trigger if exists zz_keep_updated_at_on_archive on public.projects;
create trigger zz_keep_updated_at_on_archive
  before update on public.projects
  for each row
  when (old.user_archived_at is distinct from new.user_archived_at)
  execute function public.keep_updated_at_on_archive();

drop trigger if exists zz_keep_updated_at_on_archive on public.templates;
create trigger zz_keep_updated_at_on_archive
  before update on public.templates
  for each row
  when (old.user_archived_at is distinct from new.user_archived_at)
  execute function public.keep_updated_at_on_archive();

commit;
