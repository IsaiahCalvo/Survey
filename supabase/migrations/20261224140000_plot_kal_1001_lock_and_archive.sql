-- KAL-1001: a Plot job kept online can be locked and archived, as a Survey document can.
--
-- Lock: the person who shared the job, or the owner of its Project, declares
-- it final. From then on no one can change it, themselves included, until they
-- unlock it. The database refuses every change to the job: a new save, a
-- rename, a move to another Project, being taken out of its Project, going to
-- Archive, and a new file. Everyone who could open it still can.
--
-- Archive: Delete on Plot's Home puts the job in Archive. It leaves everyone's
-- lists. The same two people can restore it. Nothing here deletes a job row or
-- a job file: "Delete forever" takes the job out of Archive and leaves the row
-- marked removed, as plot_remove_job always has.
--
-- An archived job also carries removed_at, so every function that already skips
-- removed jobs (plot_list_jobs, plot_job_role, the Kal Voe file lists) skips it
-- with no change.
--
-- Only adds things: columns, new functions, one trigger, a stricter answer from
-- plot_job_role while a job is locked, and a fix to plot.jobs_before_write. A Plot from before this keeps
-- working: it reads plot_list_jobs, which is unchanged.

alter table plot.jobs
  add column if not exists locked_at timestamptz,
  add column if not exists locked_by uuid references auth.users(id) on delete set null,
  add column if not exists locked_label text check (locked_label is null or char_length(locked_label) <= 120),
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references auth.users(id) on delete set null;

comment on column plot.jobs.locked_at is 'KAL-1001: when the job was locked. Null means it takes changes.';
comment on column plot.jobs.archived_at is 'KAL-1001: when the job went to Archive. Null means it is not there. Set together with removed_at.';

-- 1. The file-store key of one save (the same rule as plot-job-file and Plot) --
create or replace function plot.job_file_key(p_id uuid, p_revision text)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'jobs/' || lower(p_id::text) || '/'
    || coalesce(nullif(left(regexp_replace(coalesce(p_revision, 'file'), '[^A-Za-z0-9._-]', '_', 'g'), 120), ''), 'file')
    || '.plt';
$$;

-- 2. A locked job takes no changes, whoever asks -------------------------------
-- A trigger, so every way in is covered: Plot's functions, the file store's
-- commit (service role), and any later one. One thing still lands: the file of
-- the save the job was locked at, when the lock came before its upload ended.
create or replace function plot.jobs_refuse_locked()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- The row rules let any editor change a job; a lock and Archive go only through the functions below.
  if current_user in ('authenticated', 'anon')
     and ((new.locked_at, new.locked_by, new.locked_label) is distinct from (old.locked_at, old.locked_by, old.locked_label)
          or (new.archived_at is distinct from old.archived_at and new.archived_at is not null)) then
    raise exception 'Only the person who shared this job or the Project''s owner can do that.' using errcode = '42501';
  end if;
  if old.locked_at is not null and new.locked_at is not null then
    if new.project_id is distinct from old.project_id
       or new.name is distinct from old.name
       or new.file_name is distinct from old.file_name
       or new.sheets is distinct from old.sheets
       or new.devices is distinct from old.devices
       or new.revision is distinct from old.revision
       or new.saved_at is distinct from old.saved_at
       or (new.removed_at is not null and new.removed_at is distinct from old.removed_at)
       or (new.archived_at is not null and new.archived_at is distinct from old.archived_at)
       or (new.file_key is distinct from old.file_key
           and new.file_key is distinct from plot.job_file_key(old.id, old.revision)) then
      raise exception 'This job is locked.' using errcode = 'PT423';
    end if;
  end if;
  -- A job sent again by a computer that had it comes back to the lists, as a removed one always did.
  if new.removed_at is null then
    new.archived_at := null;
    new.archived_by := null;
  end if;
  return new;
end;
$$;
revoke all on function plot.jobs_refuse_locked() from public, anon;

drop trigger if exists plot_jobs_refuse_locked on plot.jobs;
create trigger plot_jobs_refuse_locked
  before update on plot.jobs
  for each row execute function plot.jobs_refuse_locked();

-- 3. Who may lock, unlock, archive and restore ---------------------------------
-- The Project's owner, or the person who shared the job while they can still edit there.
create or replace function plot.can_manage_job(p_project_id uuid, p_created_by uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select auth.uid() is not null and (
    public.user_can_access_project(p_project_id, 'owner')
    or (p_created_by = auth.uid() and public.user_can_access_project(p_project_id, 'editor'))
  );
$$;
revoke all on function plot.can_manage_job(uuid, uuid) from public, anon;
grant execute on function plot.can_manage_job(uuid, uuid) to authenticated;

-- 4. The one way these columns change. Security definer with its own check: the
-- row rules let any editor change a job, and locking is for fewer people.
create or replace function public.plot_lock_job(p_id uuid, p_label text default null)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  job plot.jobs;
begin
  select * into job from plot.jobs j where j.id = p_id and j.removed_at is null for update;
  if not found or not plot.can_manage_job(job.project_id, job.created_by) then
    raise exception 'Only the person who shared this job or the Project''s owner can lock it.' using errcode = '42501';
  end if;
  -- Locked already: the first moment and person stay, a new label replaces the old one.
  update plot.jobs j
     set locked_at = coalesce(j.locked_at, now()),
         locked_by = coalesce(j.locked_by, auth.uid()),
         locked_label = coalesce(nullif(left(btrim(coalesce(p_label, '')), 120), ''), j.locked_label)
   where j.id = p_id;
  return true;
end;
$$;
revoke all on function public.plot_lock_job(uuid, text) from public, anon;
grant execute on function public.plot_lock_job(uuid, text) to authenticated;

create or replace function public.plot_unlock_job(p_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  job plot.jobs;
begin
  select * into job from plot.jobs j where j.id = p_id and j.removed_at is null for update;
  if not found or not plot.can_manage_job(job.project_id, job.created_by) then
    raise exception 'Only the person who shared this job or the Project''s owner can unlock it.' using errcode = '42501';
  end if;
  update plot.jobs j set locked_at = null, locked_by = null, locked_label = null where j.id = p_id;
  return true;
end;
$$;
revoke all on function public.plot_unlock_job(uuid) from public, anon;
grant execute on function public.plot_unlock_job(uuid) to authenticated;

-- p_archived true puts the job in Archive, false brings it back.
create or replace function public.plot_archive_job(p_id uuid, p_archived boolean default true)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  job plot.jobs;
begin
  select * into job from plot.jobs j where j.id = p_id and (j.removed_at is null or j.archived_at is not null) for update;
  if not found or not plot.can_manage_job(job.project_id, job.created_by) then
    raise exception 'Only the person who shared this job or the Project''s owner can do that.' using errcode = '42501';
  end if;
  if p_archived and job.archived_at is null then
    update plot.jobs j set removed_at = now(), archived_at = now(), archived_by = auth.uid() where j.id = p_id;
  elsif not p_archived and job.archived_at is not null then
    update plot.jobs j set removed_at = null, archived_at = null, archived_by = null where j.id = p_id;
  end if;
  return true;
end;
$$;
revoke all on function public.plot_archive_job(uuid, boolean) from public, anon;
grant execute on function public.plot_archive_job(uuid, boolean) to authenticated;

-- "Delete forever" from Archive: it leaves Archive too. The row stays, marked removed.
create or replace function public.plot_forget_archived_job(p_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  job plot.jobs;
begin
  select * into job from plot.jobs j where j.id = p_id and j.archived_at is not null for update;
  if not found or not plot.can_manage_job(job.project_id, job.created_by) then
    raise exception 'Only the person who shared this job or the Project''s owner can delete it.' using errcode = '42501';
  end if;
  update plot.jobs j set archived_at = null, archived_by = null where j.id = p_id;
  return true;
end;
$$;
revoke all on function public.plot_forget_archived_job(uuid) from public, anon;
grant execute on function public.plot_forget_archived_job(uuid) to authenticated;

-- 5. The job list with its lock and Archive facts -------------------------------
-- A new function, so plot_list_jobs keeps its shape for every Plot already open
-- and for the file store. Security invoker: the row rules decide what comes
-- back. An archived job comes back only to people who can edit its Project (so
-- a computer that holds a copy stops sending it); can_manage says who may
-- restore it.
create or replace function public.plot_list_jobs_with_state()
returns table (
  id uuid,
  project_id uuid,
  name text,
  file_name text,
  sheets integer,
  devices integer,
  revision text,
  saved_at timestamptz,
  file_key text,
  file_bytes bigint,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz,
  updated_at timestamptz,
  locked_at timestamptz,
  locked_by uuid,
  locked_label text,
  archived_at timestamptz,
  can_manage boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select j.id, j.project_id, j.name, j.file_name, j.sheets, j.devices, j.revision,
         j.saved_at, j.file_key, j.file_bytes, j.created_by, j.updated_by, j.created_at, j.updated_at,
         j.locked_at, j.locked_by, j.locked_label, j.archived_at,
         plot.can_manage_job(j.project_id, j.created_by)
    from plot.jobs j
   where j.removed_at is null
      or (j.archived_at is not null and public.user_can_access_project(j.project_id, 'editor'))
   order by j.updated_at desc;
$$;
revoke all on function public.plot_list_jobs_with_state() from public, anon;
grant execute on function public.plot_list_jobs_with_state() to authenticated;

-- 6. No new file for a locked job ------------------------------------------------
-- plot-job-file signs an upload link for editors. While the job is locked and
-- the file of its last save is online, everyone reads as a viewer, so no link
-- is signed that could write over that file.
create or replace function public.plot_job_role(p_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when j.locked_at is not null and j.file_key is not distinct from plot.job_file_key(j.id, j.revision)
      then case when public.user_can_access_project(j.project_id, 'viewer') then 'viewer' end
    when public.user_can_access_project(j.project_id, 'owner') then 'owner'
    when public.user_can_access_project(j.project_id, 'editor') then 'editor'
    when public.user_can_access_project(j.project_id, 'viewer') then 'viewer'
  end
    from plot.jobs j
   where j.id = p_id and j.removed_at is null and auth.uid() is not null;
$$;
revoke all on function public.plot_job_role(uuid) from public, anon;
grant execute on function public.plot_job_role(uuid) to authenticated;

-- 7. Deleting an account that shared a job into someone else's Project ----------
-- The foreign key sets created_by to null, but this trigger put the old id back,
-- so the delete failed. Now a change with no signed-in person behind it (the
-- account's own removal) may clear it; a person's change still can't.
create or replace function plot.jobs_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.created_by is not null or auth.uid() is not null then
      new.created_by := old.created_by;
    end if;
    new.created_at := old.created_at;
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end;
$$;
