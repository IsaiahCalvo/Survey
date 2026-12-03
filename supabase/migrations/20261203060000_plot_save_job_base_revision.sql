-- Plot tester report #681: a shared Plot job sent from a stale copy must not
-- replace another computer's newer save with no word.
--
-- Plot now tells plot_save_job which save its copy grew from
-- (p_base_revision). When the row holds a different save by then, and not the
-- one being sent, the send is refused with PT409 (HTTP 409), and Plot asks the
-- designer: copy theirs here, or send mine over theirs. Plot reads the job
-- list again before each send; this check covers two computers sending in the
-- same instant, which only the database can see. The row is locked while it
-- is checked, so of two such sends one lands and the other is refused.
--
-- A send with no p_base_revision (every Plot from before this change, and a
-- designer's "send mine over theirs") behaves exactly as before. A job taken
-- out of its Project, or never sent, takes any send.
--
-- The function gains one argument with a default. Postgres would keep the old
-- eight-argument function beside the new one and the API could not choose
-- between them, so the old one is replaced in the same step. No table or row
-- changes.

drop function if exists public.plot_save_job(uuid, uuid, text, text, integer, integer, text, timestamptz);

create or replace function public.plot_save_job(
  p_id uuid,
  p_project_id uuid,
  p_name text,
  p_file_name text,
  p_sheets integer default 0,
  p_devices integer default 0,
  p_revision text default null,
  p_saved_at timestamptz default null,
  p_base_revision text default null
)
returns plot.jobs
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  saved plot.jobs;
  held text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to share a Plot job.' using errcode = '42501';
  end if;
  if p_base_revision is not null then
    select j.revision into held
    from plot.jobs j
    where j.id = p_id and j.removed_at is null
    for update;
    if found and held is not null and held is distinct from p_base_revision and held is distinct from p_revision then
      raise exception 'Another computer sent a newer save of this job.'
        using errcode = 'PT409', detail = held;
    end if;
  end if;
  insert into plot.jobs as j (id, project_id, name, file_name, sheets, devices, revision, saved_at)
  values (p_id, p_project_id, btrim(p_name), btrim(p_file_name),
          greatest(coalesce(p_sheets, 0), 0), greatest(coalesce(p_devices, 0), 0), p_revision, p_saved_at)
  on conflict (id) do update
    set project_id = excluded.project_id,
        name = excluded.name,
        file_name = excluded.file_name,
        sheets = excluded.sheets,
        devices = excluded.devices,
        revision = excluded.revision,
        saved_at = excluded.saved_at,
        removed_at = null
  returning * into saved;
  return saved;
end;
$$;

revoke all on function public.plot_save_job(uuid, uuid, text, text, integer, integer, text, timestamptz, text) from public, anon;
grant execute on function public.plot_save_job(uuid, uuid, text, text, integer, integer, text, timestamptz, text) to authenticated;
