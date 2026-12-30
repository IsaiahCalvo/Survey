-- KAL-1055: a Project shared as "Can comment" shows in Walkthru and Plot too.
--
-- Both apps list a person's Projects with plot_my_projects(), which was written
-- before the Commenter role and left its people out, so a Commenter saw the
-- Project in Survey and nothing of it in the other two. A Commenter reads what
-- a Viewer reads, and neither app has a part only a Commenter may use, so both
-- get the role 'viewer': every button a Viewer must not have stays away, in the
-- versions already installed as well.
--
-- Same name, same columns, same grants; no row changes. The file can run twice.
create or replace function public.plot_my_projects()
returns table (project_id uuid, name text, role text, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.name::text, 'owner'::text, p.updated_at
    from public.projects p
   where p.user_id = auth.uid()
     and p.user_archived_at is null
     and coalesce(p.archived, false) = false
  union all
  select p.id, p.name::text, case c.role when 'commenter' then 'viewer' else c.role end, p.updated_at
    from public.project_collaborators c
    join public.projects p on p.id = c.project_id
   where c.user_id = auth.uid()
     and c.status = 'active'
     and c.role in ('viewer', 'commenter', 'editor', 'owner')
     and p.user_id <> auth.uid()
     and p.user_archived_at is null
     and coalesce(p.archived, false) = false
  order by 4 desc nulls last;
$$;

revoke all on function public.plot_my_projects() from public, anon;
grant execute on function public.plot_my_projects() to authenticated;
