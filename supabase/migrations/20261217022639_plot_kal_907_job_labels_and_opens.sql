-- KAL-907: Plot Home's labels and Last opened in the Kal Voe account, as
-- Survey's (20261110171000_home_library.sql: document_tags, document_opens)
-- and Walkthru's (walkthrough_labels, walkthrough_opens), so a person's Plot
-- labels follow them to every device.
--
-- Both are PERSONAL: each person labels and opens Plot jobs for themselves,
-- also jobs shared with them, and nobody else sees them. So they live in
-- per-person rows, never on the job.
--
-- A row's job is the job's own id: the Plot Project id kept in the .plt,
-- which is plot.jobs.id once the job is shared (20261123213000). A job kept
-- only on the person's computer has no plot.jobs row yet, so job_id has no
-- foreign key; when such a job is shared, its row has the same id and its
-- labels are already there. A job that IS in plot.jobs can only be marked by
-- someone who can see it.
--
-- Plot's rows live in schema plot, which is not exposed through the API;
-- Plot reads and writes through the public.plot_* functions below:
--
--   plot_list_job_marks()               this person's labels and opens
--   plot_set_job_labels(uuid, text[])   one job's labels, replaced
--   plot_mark_job_opened(uuid)          an open, stamped with the server's clock
--   plot_merge_job_marks(jsonb)         what a device kept before signing in,
--                                       added once (labels joined; an open
--                                       kept only if newer, and never later
--                                       than the server's now)
--
-- Additive only: two tables and their functions. Nothing is removed.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

create schema if not exists plot;

-- 1. Labels -------------------------------------------------------------------
create table if not exists plot.job_labels (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  job_id uuid not null,
  label text not null check (char_length(btrim(label)) between 1 and 40 and label = btrim(label)),
  created_at timestamptz not null default now(),
  primary key (user_id, job_id, label)
);
create index if not exists plot_job_labels_job_idx on plot.job_labels (job_id);

comment on table plot.job_labels is
  'KAL-907: a person''s own labels on Plot jobs (Home). job_id = the Plot Project id in the .plt (= plot.jobs.id once shared).';

-- 2. Last opened --------------------------------------------------------------
create table if not exists plot.job_opens (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  job_id uuid not null,
  opened_at timestamptz not null default now(),
  primary key (user_id, job_id)
);
create index if not exists plot_job_opens_job_idx on plot.job_opens (job_id);

comment on table plot.job_opens is
  'KAL-907: when a person last opened a Plot job (Home''s Last opened). Written only by public.plot_mark_job_opened / plot_merge_job_marks.';

-- 3. May the caller mark this job? -------------------------------------------
-- Yes for a job not in plot.jobs (one kept on the person's own computer), and
-- for a shared job they can see. Security definer, so a shared row the caller
-- cannot see still counts as there (and says no). Anonymous sessions never mark.
create or replace function plot.job_markable(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'true'
     and p_job_id is not null
     and (
       not exists (select 1 from plot.jobs j where j.id = p_job_id)
       or exists (
         select 1 from plot.jobs j
          where j.id = p_job_id
            and public.user_can_access_project(j.project_id, 'viewer')
       )
     );
$$;
revoke all on function plot.job_markable(uuid) from public, anon;
grant execute on function plot.job_markable(uuid) to authenticated;

-- 4. Row rules: every row is the caller's own ----------------------------------
alter table plot.job_labels enable row level security;

drop policy if exists plot_job_labels_select_own on plot.job_labels;
create policy plot_job_labels_select_own on plot.job_labels
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists plot_job_labels_insert_own on plot.job_labels;
create policy plot_job_labels_insert_own on plot.job_labels
  for insert to authenticated
  with check (user_id = (select auth.uid()) and plot.job_markable(job_id));

drop policy if exists plot_job_labels_delete_own on plot.job_labels;
create policy plot_job_labels_delete_own on plot.job_labels
  for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on plot.job_labels from public, anon, authenticated;
grant select, insert, delete on plot.job_labels to authenticated;
grant all on plot.job_labels to service_role;

alter table plot.job_opens enable row level security;

drop policy if exists plot_job_opens_select_own on plot.job_opens;
create policy plot_job_opens_select_own on plot.job_opens
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Reads only: writes go through plot_mark_job_opened and plot_merge_job_marks.
revoke all on plot.job_opens from public, anon, authenticated;
grant select on plot.job_opens to authenticated;
grant all on plot.job_opens to service_role;

-- 5. Caps: a runaway script cannot fill the tables; no real library comes near.
create or replace function plot.job_labels_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from plot.job_labels where user_id = new.user_id) >= 2000 then
    raise exception 'label limit reached' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function plot.job_labels_cap() from public, anon, authenticated;

drop trigger if exists plot_job_labels_cap on plot.job_labels;
create trigger plot_job_labels_cap
  before insert on plot.job_labels
  for each row execute function plot.job_labels_cap();

-- Opens have no job to cascade from, so a person keeps their 2,000 newest.
create or replace function plot.job_opens_trim(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from plot.job_opens o
   where o.user_id = p_user
     and o.job_id in (
       select job_id from plot.job_opens
        where user_id = p_user
        order by opened_at desc
        offset 2000
     );
$$;
revoke all on function plot.job_opens_trim(uuid) from public, anon, authenticated;

-- 6. Read: this person's labels and opens, one row per job ---------------------
-- Security invoker: the row rules above return only the caller's rows.
create or replace function public.plot_list_job_marks()
returns table (job_id uuid, labels text[], opened_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with l as (
    select x.job_id, array_agg(x.label order by x.created_at, x.label) as labels
      from plot.job_labels x
     where x.user_id = auth.uid()
     group by x.job_id
  ), o as (
    select y.job_id, y.opened_at
      from plot.job_opens y
     where y.user_id = auth.uid()
  )
  select coalesce(l.job_id, o.job_id), coalesce(l.labels, '{}'::text[]), o.opened_at
    from l full join o on o.job_id = l.job_id;
$$;
revoke all on function public.plot_list_job_marks() from public, anon;
grant execute on function public.plot_list_job_marks() to authenticated;

-- 7. One job's labels, replaced ----------------------------------------------
-- Security invoker: the insert rule checks the job, the cap trigger the count.
-- Labels are trimmed, 1 to 40 characters, and each kept once (case aside).
create or replace function public.plot_set_job_labels(p_job_id uuid, p_labels text[])
returns text[]
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_label text;
  v_kept text[] := '{}'::text[];
begin
  if v_user is null then
    raise exception 'Sign in to keep labels in your account.' using errcode = '42501';
  end if;
  if not plot.job_markable(p_job_id) then
    raise exception 'You can''t label that job.' using errcode = '42501';
  end if;
  foreach v_label in array coalesce(p_labels, '{}'::text[]) loop
    v_label := btrim(regexp_replace(coalesce(v_label, ''), '\s+', ' ', 'g'));
    if char_length(v_label) between 1 and 40
       and not exists (select 1 from unnest(v_kept) k where lower(k) = lower(v_label)) then
      v_kept := v_kept || v_label;
    end if;
  end loop;
  delete from plot.job_labels where user_id = v_user and job_id = p_job_id and not (label = any (v_kept));
  insert into plot.job_labels (user_id, job_id, label)
  select v_user, p_job_id, k from unnest(v_kept) k
  on conflict (user_id, job_id, label) do nothing;
  return v_kept;
end;
$$;
revoke all on function public.plot_set_job_labels(uuid, text[]) from public, anon;
grant execute on function public.plot_set_job_labels(uuid, text[]) to authenticated;

-- 8. An open, on the server's clock ------------------------------------------
-- A device with a wrong clock cannot put a job at the top for good.
create or replace function public.plot_mark_job_opened(p_job_id uuid)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_now timestamptz := now();
begin
  if not plot.job_markable(p_job_id) then
    return null;
  end if;
  insert into plot.job_opens (user_id, job_id, opened_at)
  values (v_user, p_job_id, v_now)
  on conflict (user_id, job_id) do update set opened_at = excluded.opened_at;
  perform plot.job_opens_trim(v_user);
  return v_now;
end;
$$;
revoke all on function public.plot_mark_job_opened(uuid) from public, anon;
grant execute on function public.plot_mark_job_opened(uuid) to authenticated;

-- 9. What a device kept, added once ------------------------------------------
-- p_marks: [{ "job_id": uuid, "labels": [text], "opened_at": timestamptz|null }].
-- Labels are added to what the account has (never removed); an open is kept
-- only when newer than the account's, and is never later than the server's
-- now. A job the caller may not mark, a bad id or a label past the cap is
-- skipped, not an error, so one stale entry never stops the rest.
-- Security definer (opens are not writable directly); every row is the
-- caller's own.
create or replace function public.plot_merge_job_marks(p_marks jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_now timestamptz := now();
  v_mark jsonb;
  v_job uuid;
  v_label text;
  v_at timestamptz;
  v_count integer;
  v_done integer := 0;
begin
  if v_user is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true' then
    raise exception 'Sign in to keep labels in your account.' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_marks, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_marks, '[]'::jsonb)) > 5000 then
    raise exception 'Send at most 5,000 marks at a time.' using errcode = '22023';
  end if;
  select count(*) into v_count from plot.job_labels where user_id = v_user;
  for v_mark in select value from jsonb_array_elements(coalesce(p_marks, '[]'::jsonb)) loop
    begin
      v_job := (v_mark ->> 'job_id')::uuid;
    exception when others then
      continue;
    end;
    if not plot.job_markable(v_job) then
      continue;
    end if;
    if jsonb_typeof(v_mark -> 'labels') = 'array' then
      for v_label in select value from jsonb_array_elements_text(v_mark -> 'labels') loop
        v_label := btrim(regexp_replace(coalesce(v_label, ''), '\s+', ' ', 'g'));
        continue when char_length(v_label) not between 1 and 40;
        continue when exists (
          select 1 from plot.job_labels x
           where x.user_id = v_user and x.job_id = v_job and lower(x.label) = lower(v_label)
        );
        exit when v_count >= 2000;
        insert into plot.job_labels (user_id, job_id, label) values (v_user, v_job, v_label)
        on conflict (user_id, job_id, label) do nothing;
        v_count := v_count + 1;
      end loop;
    end if;
    begin
      v_at := nullif(v_mark ->> 'opened_at', '')::timestamptz;
    exception when others then
      v_at := null;
    end;
    -- Never later than the server's now (least() would skip a null, so not used here).
    if v_at is not null and v_at > v_now then
      v_at := v_now;
    end if;
    if v_at is not null then
      insert into plot.job_opens (user_id, job_id, opened_at)
      values (v_user, v_job, v_at)
      on conflict (user_id, job_id) do update
        set opened_at = greatest(plot.job_opens.opened_at, excluded.opened_at);
    end if;
    v_done := v_done + 1;
  end loop;
  perform plot.job_opens_trim(v_user);
  return v_done;
end;
$$;
revoke all on function public.plot_merge_job_marks(jsonb) from public, anon;
grant execute on function public.plot_merge_job_marks(jsonb) to authenticated;

commit;
