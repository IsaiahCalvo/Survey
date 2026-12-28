-- Locking or unlocking a document is not an edit.
--
-- update_documents_updated_at stamps updated_at on every update, so a lock
-- moved "Last edited" to today and put the document first in the list. Same
-- answer as 20261224120410 (Archive): put the old value back when locked_at is
-- what changed. Adds one trigger; no row is changed.
begin;
set local lock_timeout = '5s';

drop trigger if exists zz_keep_updated_at_on_lock on public.documents;
create trigger zz_keep_updated_at_on_lock
  before update on public.documents
  for each row
  when (old.locked_at is distinct from new.locked_at)
  execute function public.keep_updated_at_on_archive();

commit;
