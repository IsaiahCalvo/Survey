-- KAL-1055: which walks and Survey jobs a shared Plot job was made from.
--
-- A walk opened in Plot with no Project makes a document with an id of its
-- own. Shared into a Project later, nothing on the server said which walk it
-- came from, so a colleague who opened the same walk got a second job. Plot
-- now notes it after each save, and asks for it when a walk or a Survey job is
-- opened on a computer that has no copy.
--
-- Adds one column and two functions. Every function already there keeps its
-- shape, so a Plot from before this change works as it did.

alter table plot.jobs
  add column if not exists made_from text[] not null default '{}';

comment on column plot.jobs.made_from is
  'KAL-1055: what the job was made from: walkthru:<walk id>, survey:<job id>. Told by Plot after a save.';

-- What this job was made from. Security invoker: the row rules let only an
-- editor of its Project say it.
create or replace function public.plot_note_job_sources(p_id uuid, p_sources text[])
returns boolean
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  told text[];
begin
  if auth.uid() is null then
    raise exception 'Sign in to share a Plot job.' using errcode = '42501';
  end if;
  select coalesce(array_agg(s.source order by s.source), '{}') into told
    from (
      select distinct each as source
        from unnest(p_sources) as each
       where each ~ '^(walkthru|survey):[^[:space:]]{1,100}$'
       order by each
       limit 200
    ) s;
  update plot.jobs j
     set made_from = told
   where j.id = p_id and j.removed_at is null and j.made_from is distinct from told;
  return found;
end;
$$;
revoke all on function public.plot_note_job_sources(uuid, text[]) from public, anon;
grant execute on function public.plot_note_job_sources(uuid, text[]) to authenticated;

-- The jobs made from one walk or Survey job, the archived ones too. Security
-- invoker: only those in a Project this person can open.
create or replace function public.plot_jobs_made_from(p_source text)
returns setof uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select j.id
    from plot.jobs j
   where p_source = any (j.made_from)
     and (j.removed_at is null or j.archived_at is not null)
   order by j.updated_at desc;
$$;
revoke all on function public.plot_jobs_made_from(text) from public, anon;
grant execute on function public.plot_jobs_made_from(text) to authenticated;
