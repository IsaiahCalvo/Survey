-- Mirror of a Walkthru migration (Walkthru PR #505, issue #391) that was
-- applied to the shared database on 2026-11-29 16:11 UTC under this version.
-- Production deploys run `supabase db push`, which stops when the live
-- database holds a version this folder lacks, so the file has to be here.
-- It is already applied live; it only runs on fresh databases (local, e2e).
--
-- Allow Building, Wing, and Floor rows on blank and copied pages (#391).
--
-- Blank and copied pages use page_index > 1,000,000 (MAX_SOURCE_PAGE_INDEX),
-- up to Postgres int4 max. PR #396 relaxed savePageLocationAction in app code,
-- but page_locations still carried `check (page_index >= 0 and page_index <= 1000000)`,
-- rejecting every blank or copied page in Postgres.
do $migration$
declare
  tbl record;
  con record;
begin
  for tbl in
    select n.nspname as schema_name, c.oid as table_oid, c.relname as table_name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r'
      and c.relname = 'page_locations'
      and n.nspname in ('public', 'walkthru')
  loop
    for con in
      select conname
      from pg_constraint
      where conrelid = tbl.table_oid
        and contype = 'c'
        and pg_get_constraintdef(oid) ~* 'page_index'
    loop
      execute format(
        'alter table %I.%I drop constraint %I',
        tbl.schema_name,
        tbl.table_name,
        con.conname
      );
    end loop;

    execute format(
      'alter table %I.%I add constraint page_locations_page_index_check check (page_index >= 0)',
      tbl.schema_name,
      tbl.table_name
    );
  end loop;
end
$migration$;
