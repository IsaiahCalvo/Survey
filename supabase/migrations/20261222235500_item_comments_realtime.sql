-- Comments on an Issue or Task, live for a teammate who has it open (#2551).
--
-- A comment sent or deleted by one person stayed as it was in another
-- person's open tab until a reload: project_item_comments was not in the
-- supabase_realtime publication. Survey listens only while an item's details
-- are open (src/projectItems/projectLiveSync.js), and the table's SELECT
-- policy still decides who hears a row. A DELETE carries only the id.
--
-- To undo: alter publication supabase_realtime drop table public.project_item_comments;
do $publication$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and to_regclass('public.project_item_comments') is not null
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'project_item_comments'
    ) then
    alter publication supabase_realtime add table public.project_item_comments;
  end if;
end
$publication$;
