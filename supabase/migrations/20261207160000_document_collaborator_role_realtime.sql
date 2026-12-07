-- Deliver role changes to open document tabs through their existing
-- document_collaborators subscription. The table's SELECT policies still
-- determine which events each client receives.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public'
        and tablename = 'document_collaborators'
    )
  then
    alter publication supabase_realtime add table public.document_collaborators;
  end if;
end
$$;
