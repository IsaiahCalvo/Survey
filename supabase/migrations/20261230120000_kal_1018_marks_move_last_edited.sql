-- KAL-1018: "Last edited" follows the marks on a document.
--
-- documents.updated_at only moved when the document's own row changed (its
-- name, say). A drawing marked up all day still said the day it was uploaded,
-- and stayed low in Home's list. Walkthru has done this since 20261224120450.
-- Every edit a person makes writes a line in History, and opening a document
-- writes none, so a new History line is the sign: at most once a minute for
-- each document. A line that can't move the date is still kept.
--
-- Adds one function and one trigger; changes no row. The file can run twice.
begin;
set local lock_timeout = '5s';

create or replace function public.touch_document_last_edited()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Skip a row another save is moving right now: that save will do.
  update public.documents d
     set updated_at = now()
   where d.id = (
     select stale.id
       from public.documents stale
      where stale.id = new.document_id
        and stale.updated_at < now() - interval '1 minute'
        for no key update skip locked
   );
  return null;
exception when others then
  raise warning 'touch_document_last_edited failed: %', sqlerrm;
  return null;
end;
$$;

revoke all on function public.touch_document_last_edited() from public, anon, authenticated;

drop trigger if exists zz_touch_document_last_edited on public.document_history_events;
create trigger zz_touch_document_last_edited
  after insert on public.document_history_events
  for each row
  execute function public.touch_document_last_edited();

commit;
