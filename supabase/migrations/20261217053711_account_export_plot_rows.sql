-- KAL-907: Download my data holds the person's Plot work too.
--
-- export-account already returns the person's Survey rows and, through
-- account_export_walkthru_rows (20261212180000), their Walkthru rows. Plot's
-- rows live in schema plot, which the REST API does not expose, so they come
-- the same way: one service-role function, one row per record as
-- { table_name, row_data }.
--
--   jobs        Plot jobs in the Survey Projects the person owns (projects
--               they made, and Projects where they are an active owner), as
--               export-account scopes Survey projects. Each row carries the
--               Project's name (project_name) so the app can put the job's
--               file in a folder named for it.
--   job_labels  the person's own labels on Plot jobs (20261217022639).
--   job_opens   when the person last opened each Plot job.
--
-- plot.r2_objects and plot.r2_usage_daily are Plot's storage ledger, shared by
-- everyone, so they stay out; the job files themselves come as download links
-- (see export-account and _shared/accountExportPlot.js).
--
-- Additive only: one function. No table, column or row is changed.

create or replace function public.account_export_plot_rows(target_user_id uuid)
returns table (table_name text, row_data jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required';
  end if;

  return query
    select 'jobs'::text, to_jsonb(j) || jsonb_build_object('project_name', p.name)
      from plot.jobs j
      join public.projects p on p.id = j.project_id
     where p.user_id = target_user_id
        or exists (
          select 1 from public.project_collaborators c
           where c.project_id = p.id
             and c.user_id = target_user_id
             and c.status = 'active'
             and c.role = 'owner'
        )
     order by j.created_at, j.id;

  return query
    select 'job_labels'::text, to_jsonb(l)
      from plot.job_labels l
     where l.user_id = target_user_id
     order by l.job_id, l.created_at, l.label;

  return query
    select 'job_opens'::text, to_jsonb(o)
      from plot.job_opens o
     where o.user_id = target_user_id
     order by o.opened_at desc, o.job_id;
end;
$$;

revoke all on function public.account_export_plot_rows(uuid) from public, anon, authenticated;
grant execute on function public.account_export_plot_rows(uuid) to service_role;
