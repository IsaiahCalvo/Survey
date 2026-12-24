-- Walkthru (schema walkthru), KAL-1001: "Template page below". A blank page's
-- entry in walkthroughs.page_order may name the paper whose lines it shows
-- ("paper": "notebook"). Only the entry check of save_walkthrough_page_order
-- changes: one more allowed key, on blank pages only.
--
-- This part stays first in the file: the app offers Template page once
-- walkthru.pdf_form_values (below) answers, so that table must not be there
-- before the page order takes a paper.
do $kal1001paper$
declare
  save_order constant regprocedure := to_regprocedure('walkthru.save_walkthrough_page_order(uuid,integer,jsonb)');
  definition text;
  old_keys constant text := $t$'widthPt', 'heightPt'))$t$;
  new_keys constant text := $t$'widthPt', 'heightPt', 'paper'))$t$;
  old_count constant text := 'not between 3 and 11';
  new_count constant text := 'not between 3 and 12';
  old_check constant text := $t$or ((v_entry ? 'widthPt') <> (v_entry ? 'heightPt'))$t$;
  new_check constant text := $t$or (v_entry ? 'paper' and (
            not v_entry ? 'blank'
            or jsonb_typeof(v_entry -> 'paper') is distinct from 'string'
            or (v_entry ->> 'paper') !~ '^[a-z0-9-]{1,40}$'))
       $t$;
begin
  if save_order is null then
    raise notice 'KAL-1001 template pages skipped: schema walkthru is not in this database';
    return;
  end if;
  set local lock_timeout = '5s';
  definition := pg_get_functiondef(save_order);
  if strpos(definition, new_keys) > 0 then
    return;
  end if;
  if strpos(definition, old_keys) = 0 or strpos(definition, old_count) = 0 or strpos(definition, old_check) = 0 then
    raise exception 'Unexpected Walkthru page order function';
  end if;
  execute replace(replace(replace(definition, old_keys, new_keys), old_count, new_count), old_check, new_check || old_check);
end
$kal1001paper$;

-- Walkthru (schema walkthru), KAL-1001: what people type into a PDF's own
-- form fields (text, tick box, round button, drop-down, list). Adds
-- walkthru.pdf_form_values, its row rules and its live notes. Nothing is
-- removed.
--
-- One row per field of one file in one walk; the last value to arrive stays.
-- Anyone who can open the walk reads them, anyone who can edit it writes them,
-- as with its marks. asset_id has no foreign key: the values wait on a device
-- while the walk itself may still be on its way up.
--
-- Production has schema walkthru (KAL-579), but this repo's migrations don't
-- build it, so a fresh local database skips this file instead of failing.
do $kal1001form$
begin
  if to_regclass('walkthru.walkthroughs') is null
     or to_regprocedure('walkthru_private.current_user_can_write_walkthrough(uuid)') is null
     or to_regprocedure('walkthru_private.current_user_can_read_walkthrough(uuid)') is null then
    raise notice 'KAL-1001 form values skipped: schema walkthru is not in this database';
    return;
  end if;
  execute $kal1001formsql$
create table if not exists walkthru.pdf_form_values (
  id uuid primary key default gen_random_uuid(),
  walkthrough_id uuid not null references walkthru.walkthroughs(id) on delete cascade,
  asset_id uuid not null,
  field_id text not null check (char_length(field_id) between 1 and 100),
  field_name text check (char_length(field_name) <= 2000),
  field_type text check (char_length(field_type) <= 40),
  value jsonb not null check (
    jsonb_typeof(value) in ('string', 'boolean') and octet_length(value::text) <= 200000
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null default auth.uid(),
  unique (walkthrough_id, asset_id, field_id)
);

create index if not exists pdf_form_values_updated_by_idx
  on walkthru.pdf_form_values (updated_by) where updated_by is not null;

alter table walkthru.pdf_form_values enable row level security;

drop policy if exists pdf_form_values_select on walkthru.pdf_form_values;
create policy pdf_form_values_select on walkthru.pdf_form_values
  for select to authenticated
  using (walkthru_private.current_user_can_read_walkthrough(walkthrough_id));

drop policy if exists pdf_form_values_insert on walkthru.pdf_form_values;
create policy pdf_form_values_insert on walkthru.pdf_form_values
  for insert to authenticated
  with check (walkthru_private.current_user_can_write_walkthrough(walkthrough_id));

drop policy if exists pdf_form_values_update on walkthru.pdf_form_values;
create policy pdf_form_values_update on walkthru.pdf_form_values
  for update to authenticated
  using (walkthru_private.current_user_can_write_walkthrough(walkthrough_id))
  with check (walkthru_private.current_user_can_write_walkthrough(walkthrough_id));

revoke all on walkthru.pdf_form_values from public, anon, authenticated;
grant select on walkthru.pdf_form_values to authenticated;
grant insert (walkthrough_id, asset_id, field_id, field_name, field_type, value)
  on walkthru.pdf_form_values to authenticated;
grant update (walkthrough_id, asset_id, field_id, field_name, field_type, value)
  on walkthru.pdf_form_values to authenticated;
grant all on walkthru.pdf_form_values to service_role;

-- Who and when come from the database, not from the page.
create or replace function walkthru_private.stamp_pdf_form_value()
returns trigger
language plpgsql
set search_path = ''
as $fn$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$fn$;
revoke all on function walkthru_private.stamp_pdf_form_value() from public, anon, authenticated;

drop trigger if exists stamp_pdf_form_value on walkthru.pdf_form_values;
create trigger stamp_pdf_form_value
  before insert or update on walkthru.pdf_form_values
  for each row execute function walkthru_private.stamp_pdf_form_value();
$kal1001formsql$;

  -- "This row changed" for everyone who has the walk open (KAL-985). The note
  -- carries ids only; each screen reads the row under the rules above.
  if to_regprocedure('public.send_row_notes()') is null then
    raise notice 'KAL-1001 form values: no live notes, public.send_row_notes() is not in this database';
    return;
  end if;
  execute $kal1001formnotes$
drop trigger if exists row_notes_walkthrough_insert on walkthru.pdf_form_values;
create trigger row_notes_walkthrough_insert
  after insert on walkthru.pdf_form_values
  referencing new table as new_rows
  for each statement execute function public.send_row_notes('walkthrough', 'walkthrough_id', 'id');
drop trigger if exists row_notes_walkthrough_update on walkthru.pdf_form_values;
create trigger row_notes_walkthrough_update
  after update on walkthru.pdf_form_values
  referencing new table as new_rows
  for each statement execute function public.send_row_notes('walkthrough', 'walkthrough_id', 'id');
$kal1001formnotes$;
end
$kal1001form$;

-- Duplicate a walk: the copy gets the typed values too, pointed at its own
-- copy of the file, as the PDF mark edits are.
do $kal1001copy$
declare
  duplicate constant regprocedure :=
    to_regprocedure('walkthru_private.duplicate_walkthrough_internal(uuid,jsonb)');
  definition text;
  anchor constant text := $t$  for v_place in
    select * from walkthru.page_locations p$t$;
  copy_values constant text := $t$  insert into walkthru.pdf_form_values (walkthrough_id, asset_id, field_id, field_name, field_type, value)
  select v_new_id, (v_assets -> f.asset_id::text ->> 'id')::uuid, f.field_id, f.field_name, f.field_type, f.value
  from walkthru.pdf_form_values f
  where f.walkthrough_id = p_source_walkthrough_id and v_assets ? f.asset_id::text;

$t$;
begin
  if duplicate is null or to_regclass('walkthru.pdf_form_values') is null then
    return;
  end if;
  definition := pg_get_functiondef(duplicate);
  if strpos(definition, 'walkthru.pdf_form_values') > 0 then
    return;
  end if;
  if strpos(definition, anchor) = 0 then
    -- Duplicate keeps working; only the typed values stay behind.
    raise warning 'KAL-1001: unexpected duplicate_walkthrough_internal, typed form values are not copied';
    return;
  end if;
  execute replace(definition, anchor, copy_values || anchor);
end
$kal1001copy$;

notify pgrst, 'reload schema';
