-- KAL-971: a drawing that was ever synced with Excel can be deleted again.
--
-- excel_sync_audit is append-only: its trigger refused every UPDATE and DELETE.
-- That also refused the two its own foreign keys make:
--   document_id  ON DELETE CASCADE   deleting the drawing (Archive -> Delete
--                                    forever, the archive sweep, a Project)
--   actor_id     ON DELETE SET NULL  deleting the person's account
-- so both failed for good once a row existed. Same rule as
-- 20260802010000_allow_last_owner_document_cascade.sql: let them through only
-- when the parent row is already gone. Any other change is still refused, for
-- the table owner too.
--
-- Only replaces the trigger function. No table, column or row is changed here.

create or replace function public.kal309_audit_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.documents where id = old.document_id) then
      return old;
    end if;
  elsif new.actor_id is null
    and old.actor_id is not null
    and to_jsonb(new) - 'actor_id' = to_jsonb(old) - 'actor_id'
    and not exists (select 1 from auth.users where id = old.actor_id) then
    return new;
  end if;
  raise exception 'excel_sync_audit is append-only (% blocked)', tg_op;
end;
$$;
