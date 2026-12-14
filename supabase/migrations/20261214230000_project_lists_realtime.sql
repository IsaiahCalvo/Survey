-- Survey's Issues/Tasks and Photos lists, live for everyone on the project
-- (KAL-925, GitHub #2454 and #2490).
--
-- Two people on one project saw each other's issue, task and photo changes
-- only after a reload: these tables were never in the supabase_realtime
-- publication, so the lists had nothing to listen to. The lists now listen
-- (src/projectItems/projectLiveSync.js) with one channel per open project,
-- INSERT and UPDATE filtered by project_id, so Realtime checks row security
-- only for the people who have that project open. Each table's existing
-- SELECT policy (user_can_access_project ... 'viewer') still decides who
-- hears a row. DELETE events carry only the primary key, as before.
--
-- Only these three tables are added; 20261127220100 took unwatched tables
-- off the publication to save database work, and that still stands.
--
-- To undo: alter publication supabase_realtime drop table public.<name>;
do $publication$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;
  foreach t in array array['project_items', 'project_photos', 'project_photo_links'] loop
    if to_regclass('public.' || t) is not null and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end
$publication$;
