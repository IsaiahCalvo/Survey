-- Walkthru (schema walkthru), KAL-1018: a walk's bookmarks were kept on one
-- device alone. Adds walkthru.walkthrough_bookmarks, its row rules and its live
-- notes, so everyone who opens the walk has them, on every device, as Survey's
-- are. Nothing is removed and no row is changed.
--
-- One row per bookmark or folder, so two people who change different ones never
-- undo each other. A row of kind "file" says that the bookmarks a PDF came with
-- have been taken in (its name is the file's id), so a deleted one stays gone.
-- A deleted bookmark keeps its row with deleted = true, for the same reason.
-- floor_id has no foreign key: a bookmark can come up before its page does.
--
-- Production has schema walkthru (KAL-579), but this repo's migrations don't
-- build it, so a fresh local database skips this file instead of failing.
do $kal1018bookmarks$
begin
  if to_regclass('walkthru.walkthroughs') is null
     or to_regprocedure('walkthru_private.current_user_can_write_walkthrough(uuid)') is null
     or to_regprocedure('walkthru_private.current_user_can_read_walkthrough(uuid)') is null then
    raise notice 'KAL-1018 bookmarks skipped: schema walkthru is not in this database';
    return;
  end if;
  set local lock_timeout = '5s';
  execute $kal1018sql$
create table if not exists walkthru.walkthrough_bookmarks (
  walkthrough_id uuid not null references walkthru.walkthroughs(id) on delete cascade,
  bookmark_id text not null check (char_length(bookmark_id) between 1 and 200),
  kind text not null check (kind in ('bookmark', 'folder', 'file')),
  name text not null check (char_length(name) between 1 and 500),
  parent_id text check (char_length(parent_id) between 1 and 200),
  place integer not null default 0,
  floor_id uuid,
  page_index integer check (page_index >= 0),
  page_number integer check (page_number >= 0),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null default auth.uid(),
  primary key (walkthrough_id, bookmark_id)
);

create index if not exists walkthrough_bookmarks_updated_by_idx
  on walkthru.walkthrough_bookmarks (updated_by) where updated_by is not null;

alter table walkthru.walkthrough_bookmarks enable row level security;

drop policy if exists walkthrough_bookmarks_select on walkthru.walkthrough_bookmarks;
create policy walkthrough_bookmarks_select on walkthru.walkthrough_bookmarks
  for select to authenticated
  using (walkthru_private.current_user_can_read_walkthrough(walkthrough_id));

drop policy if exists walkthrough_bookmarks_insert on walkthru.walkthrough_bookmarks;
create policy walkthrough_bookmarks_insert on walkthru.walkthrough_bookmarks
  for insert to authenticated
  with check (walkthru_private.current_user_can_write_walkthrough(walkthrough_id));

drop policy if exists walkthrough_bookmarks_update on walkthru.walkthrough_bookmarks;
create policy walkthrough_bookmarks_update on walkthru.walkthrough_bookmarks
  for update to authenticated
  using (walkthru_private.current_user_can_write_walkthrough(walkthrough_id))
  with check (walkthru_private.current_user_can_write_walkthrough(walkthrough_id));

revoke all on walkthru.walkthrough_bookmarks from public, anon, authenticated;
grant select on walkthru.walkthrough_bookmarks to authenticated;
grant insert (walkthrough_id, bookmark_id, kind, name, parent_id, place, floor_id, page_index, page_number, deleted)
  on walkthru.walkthrough_bookmarks to authenticated;
grant update (walkthrough_id, bookmark_id, kind, name, parent_id, place, floor_id, page_index, page_number, deleted)
  on walkthru.walkthrough_bookmarks to authenticated;
grant all on walkthru.walkthrough_bookmarks to service_role;

-- Who and when come from the database, not from the page.
create or replace function walkthru_private.stamp_walkthrough_bookmark()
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
revoke all on function walkthru_private.stamp_walkthrough_bookmark() from public, anon, authenticated;

drop trigger if exists stamp_walkthrough_bookmark on walkthru.walkthrough_bookmarks;
create trigger stamp_walkthrough_bookmark
  before insert or update on walkthru.walkthrough_bookmarks
  for each row execute function walkthru_private.stamp_walkthrough_bookmark();
$kal1018sql$;

  -- A locked document takes no change, as with its marks (KAL-1001).
  if to_regprocedure('walkthru_private.refuse_locked_walkthrough_change()') is not null then
    execute 'drop trigger if exists aa_refuse_locked_walkthrough on walkthru.walkthrough_bookmarks';
    execute 'create trigger aa_refuse_locked_walkthrough before insert or delete or update on walkthru.walkthrough_bookmarks for each row execute function walkthru_private.refuse_locked_walkthrough_change()';
  end if;

  -- "This row changed" for everyone who has the walk open (KAL-985). The note
  -- carries ids only; each screen reads the rows under the rules above.
  if to_regprocedure('public.send_row_notes()') is null then
    raise notice 'KAL-1018 bookmarks: no live notes, public.send_row_notes() is not in this database';
    return;
  end if;
  execute $kal1018notes$
drop trigger if exists row_notes_walkthrough_insert on walkthru.walkthrough_bookmarks;
create trigger row_notes_walkthrough_insert
  after insert on walkthru.walkthrough_bookmarks
  referencing new table as new_rows
  for each statement execute function public.send_row_notes('walkthrough', 'walkthrough_id', 'bookmark_id');
drop trigger if exists row_notes_walkthrough_update on walkthru.walkthrough_bookmarks;
create trigger row_notes_walkthrough_update
  after update on walkthru.walkthrough_bookmarks
  referencing new table as new_rows
  for each statement execute function public.send_row_notes('walkthrough', 'walkthrough_id', 'bookmark_id');
$kal1018notes$;
end
$kal1018bookmarks$;

-- Duplicate a walk: the copy gets its bookmarks too, pointed at its own floors
-- and files, as its marks are.
do $kal1018copy$
declare
  duplicate constant regprocedure :=
    to_regprocedure('walkthru_private.duplicate_walkthrough_internal(uuid,jsonb)');
  definition text;
  anchor constant text := $t$  for v_place in
    select * from walkthru.page_locations p$t$;
  copy_bookmarks constant text := $t$  insert into walkthru.walkthrough_bookmarks
    (walkthrough_id, bookmark_id, kind, name, parent_id, place, floor_id, page_index, page_number, deleted)
  select v_new_id,
    case when b.kind = 'file' then 'file:' || (v_assets -> b.name ->> 'id') else b.bookmark_id end,
    b.kind,
    case when b.kind = 'file' then v_assets -> b.name ->> 'id' else b.name end,
    b.parent_id, b.place, (v_floors ->> b.floor_id::text)::uuid, b.page_index, b.page_number, b.deleted
  from walkthru.walkthrough_bookmarks b
  where b.walkthrough_id = p_source_walkthrough_id and (b.kind <> 'file' or v_assets ? b.name);

$t$;
begin
  if duplicate is null or to_regclass('walkthru.walkthrough_bookmarks') is null then
    return;
  end if;
  definition := pg_get_functiondef(duplicate);
  if strpos(definition, 'walkthru.walkthrough_bookmarks') > 0 then
    return;
  end if;
  if strpos(definition, anchor) = 0 then
    -- Duplicate keeps working; only the bookmarks stay behind.
    raise warning 'KAL-1018: unexpected duplicate_walkthrough_internal, bookmarks are not copied';
    return;
  end if;
  execute replace(definition, anchor, copy_bookmarks || anchor);
end
$kal1018copy$;

-- "Download my data" (KAL-1017) names every table of a walk that has no owner_id.
do $kal1018export$
declare
  export_rows constant regprocedure := to_regprocedure('public.account_export_walkthru_rows(uuid)');
  definition text;
  anchor constant text := $t$      ('walkthrough_guest_links', 'created_by', true),$t$;
begin
  if export_rows is null then
    return;
  end if;
  definition := pg_get_functiondef(export_rows);
  if strpos(definition, 'walkthrough_bookmarks') > 0 then
    return;
  end if;
  if strpos(definition, anchor) = 0 then
    raise exception 'Unexpected account_export_walkthru_rows';
  end if;
  execute replace(definition, anchor, $t$      ('walkthrough_bookmarks', 'updated_by', true),
$t$ || anchor);
end
$kal1018export$;

notify pgrst, 'reload schema';
