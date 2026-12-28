-- KAL-1017: "Download my data" left out what a walk keeps in tables with no
-- owner_id (comments, form answers, changes to a PDF's own marks, History,
-- guest links, OneDrive links, labels) and what other people drew or placed on
-- the person's walks. The download says it holds every record, and Survey's
-- half already gathers a document's rows whoever wrote them.
--
-- A row comes along when the person owns it, when it belongs to a walk of
-- theirs, or when they wrote it on someone else's walk. Labels and opens are
-- private to each person: only their own. Link tokens, their hashes and link
-- passwords stay out.
--
-- Replaces one function. No table, column or row is changed.

create or replace function public.account_export_walkthru_rows(target_user_id uuid)
returns table (table_name text, row_data jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owned record;
  on_walk text := 't.walkthrough_id in (select w.id from walkthru.walkthroughs w where w.owner_id = $1)';
  -- Link tokens open a walk for anyone holding them; the rest of the row
  -- (which walk, when, views) comes along.
  pick text := 'select %L::text, to_jsonb(t) - ''token'' - ''token_hash'' - ''token_prefix''
         from walkthru.%I t
        where %s
        order by to_jsonb(t) ->> ''id'', to_jsonb(t)::text';
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required';
  end if;

  if to_regclass('walkthru.profiles') is not null then
    return query execute
      'select ''profiles''::text, to_jsonb(p) from walkthru.profiles p where p.id = $1'
      using target_user_id;
  end if;

  if to_regclass('walkthru.walkthroughs') is null then
    return;
  end if;

  for owned in
    select relation.relname as table_name,
           exists (
             select 1 from pg_catalog.pg_attribute walk_column
              where walk_column.attrelid = relation.oid
                and walk_column.attname = 'walkthrough_id'
                and not walk_column.attisdropped
           ) as has_walk
      from pg_catalog.pg_constraint c
      join pg_catalog.pg_class relation on relation.oid = c.conrelid
      join pg_catalog.pg_namespace namespace on namespace.oid = relation.relnamespace
      join pg_catalog.pg_attribute owner_column
        on owner_column.attrelid = c.conrelid and owner_column.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid = 'auth.users'::regclass
       and array_length(c.conkey, 1) = 1
       and owner_column.attname = 'owner_id'
       and namespace.nspname = 'walkthru'
       and relation.relkind in ('r', 'p')
     order by relation.relname
  loop
    return query execute format(
      pick, owned.table_name, owned.table_name,
      case when owned.has_walk then 't.owner_id = $1 or ' || on_walk else 't.owner_id = $1' end
    ) using target_user_id;
  end loop;

  for owned in
    select * from (values
      ('annotation_comments', 'author_id', true),
      ('drawing_history_events', 'actor_id', true),
      ('floor_drive_links', 'linked_by', true),
      ('imported_pdf_annotation_edits', 'created_by', true),
      ('node_sheet_links', 'linked_by', true),
      ('pdf_form_values', 'updated_by', true),
      ('walkthrough_guest_links', 'created_by', true),
      ('walkthrough_guests', 'user_id', true),
      ('walkthrough_labels', 'user_id', false),
      ('walkthrough_opens', 'user_id', false)
    ) as kept(table_name, person, whole_walk)
  loop
    continue when to_regclass(format('walkthru.%I', owned.table_name)) is null;
    return query execute format(
      pick, owned.table_name, owned.table_name,
      format('t.%I = $1', owned.person) || case when owned.whole_walk then ' or ' || on_walk else '' end
    ) using target_user_id;
  end loop;
end;
$$;

revoke execute on function public.account_export_walkthru_rows(uuid) from public, anon, authenticated;
grant execute on function public.account_export_walkthru_rows(uuid) to service_role;
