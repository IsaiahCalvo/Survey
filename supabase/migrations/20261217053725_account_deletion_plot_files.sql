-- KAL-907: Delete account removes the person's Plot job files too.
--
-- Plot jobs live in Survey Projects (plot.jobs.project_id cascades from
-- public.projects), so delete-account already removes the job rows when it
-- deletes the person's projects in its last stage. Their files did not go
-- with them: each shared job's .plt sits in R2 bucket plot-files under
-- jobs/<job id>/<revision>.plt, counted in plot.r2_objects, which has no
-- foreign key to the job. Both were left behind for good.
--
-- account_deletion_plot_files names every Plot file key of every job in a
-- Project the person owns (anyone's job there, removed ones too: they all go
-- with the Project), and delete-account removes them from R2 while the job
-- rows still exist, so a retry finds whatever is left. Once R2 confirms a
-- delete, account_deletion_forget_plot_files drops that key's ledger row,
-- which also frees its bytes in Plot's share.
--
-- Jobs in other people's Projects stay, and so do their files. plot.job_labels
-- and plot.job_opens reference auth.users on delete cascade and need nothing.
--
-- Only adds functions. No table, column or row is changed or dropped here.

create or replace function public.account_deletion_plot_files(target_user_id uuid)
returns table (job_id uuid, key text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required';
  end if;

  -- A stack without Plot's file ledger has no Plot files.
  if to_regclass('plot.r2_objects') is null or to_regclass('plot.jobs') is null then
    return;
  end if;

  return query
    select f.job_id, f.key
      from (
        select o.job_id, o.key
          from plot.r2_objects o
          join plot.jobs j on j.id = o.job_id
          join public.projects p on p.id = j.project_id
         where p.user_id = target_user_id
        union
        -- The file the job points at, should its ledger row be missing.
        select j.id, j.file_key
          from plot.jobs j
          join public.projects p on p.id = j.project_id
         where p.user_id = target_user_id
           and j.file_key is not null
      ) f
     order by f.job_id, f.key;
end;
$$;

revoke all on function public.account_deletion_plot_files(uuid) from public, anon, authenticated;
grant execute on function public.account_deletion_plot_files(uuid) to service_role;

create or replace function public.account_deletion_forget_plot_files(target_user_id uuid, p_keys text[])
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  forgotten integer := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service role required';
  end if;

  if to_regclass('plot.r2_objects') is null or to_regclass('plot.jobs') is null
     or coalesce(cardinality(p_keys), 0) = 0 then
    return 0;
  end if;

  -- Same lock as plot_r2_reserve, so Plot's share is never read half-updated.
  perform pg_advisory_xact_lock(hashtext('public.plot_r2_reserve'));

  -- Only keys of jobs in the person's own Projects, whatever the caller sends.
  delete from plot.r2_objects o
   using plot.jobs j, public.projects p
   where o.key = any (p_keys)
     and j.id = o.job_id
     and p.id = j.project_id
     and p.user_id = target_user_id;
  get diagnostics forgotten = row_count;
  return forgotten;
end;
$$;

revoke all on function public.account_deletion_forget_plot_files(uuid, text[]) from public, anon, authenticated;
grant execute on function public.account_deletion_forget_plot_files(uuid, text[]) to service_role;
