-- Keep the byte count fixed for each upload key. Retain superseded keys in
-- the quota until their links expire and R2 confirms deletion.
alter table plot.r2_objects
  add column upload_expires_at timestamptz not null default (now() + interval '10 minutes'),
  add column retired boolean not null default false;

create or replace function public.plot_r2_reserve(
  p_key text,
  p_job_id uuid,
  p_bytes bigint,
  p_class_a bigint,
  p_class_b bigint
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_limits record;
  v_day date := (now() at time zone 'utc')::date;
  v_a bigint;
  v_b bigint;
  v_stored bigint;
  v_object plot.r2_objects%rowtype;
  v_check_only boolean := p_key is not null and p_class_a = 0 and p_class_b = 0;
begin
  if p_bytes is null or p_class_a is null or p_class_b is null
     or p_bytes < 0 or p_class_a < 0 or p_class_b < 0 then
    raise exception 'plot_r2_reserve: invalid amounts';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.plot_r2_reserve'));

  if p_key is not null then
    if p_bytes not between 1 and 209715200 then return false; end if;
    select * into v_object from plot.r2_objects where key = p_key;
    if found then
      if v_object.retired or v_object.job_id <> p_job_id or v_object.bytes <> p_bytes then
        return false;
      end if;
    elsif v_check_only then
      return false;
    end if;
  end if;

  select * into v_limits from plot.r2_limits();
  select coalesce(sum(class_a), 0), coalesce(sum(class_b), 0) into v_a, v_b
    from plot.r2_usage_daily where day > v_day - 31;
  select coalesce(sum(bytes), 0) into v_stored
    from plot.r2_objects where p_key is null or key <> p_key;
  if v_a + p_class_a > v_limits.max_class_a
     or v_b + p_class_b > v_limits.max_class_b
     or (p_key is not null and v_stored + p_bytes > v_limits.max_bytes) then
    return false;
  end if;

  if v_check_only then return true; end if;

  insert into plot.r2_usage_daily as u (day, class_a, class_b)
  values (v_day, p_class_a, p_class_b)
  on conflict (day) do update
    set class_a = u.class_a + excluded.class_a,
        class_b = u.class_b + excluded.class_b;

  if p_key is not null then
    insert into plot.r2_objects (key, job_id, bytes, upload_expires_at)
    values (p_key, p_job_id, p_bytes, clock_timestamp() + interval '10 minutes')
    on conflict (key) do update set upload_expires_at = excluded.upload_expires_at;
  end if;
  return true;
end;
$$;

create function public.plot_r2_retire_expired(p_job_id uuid)
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('public.plot_r2_reserve'));
  update plot.r2_objects as o set retired = true
   where o.job_id = p_job_id and not o.retired
     and o.upload_expires_at <= now()
     and (o.committed or o.created_at < now() - interval '1 day')
     and not exists (
       select 1 from plot.jobs j where j.id = p_job_id and j.file_key = o.key
     );

  return query select key from plot.r2_objects
    where job_id = p_job_id and retired and bytes > 0;
end;
$$;
revoke all on function public.plot_r2_retire_expired(uuid) from public, anon, authenticated;
grant execute on function public.plot_r2_retire_expired(uuid) to service_role;

create or replace function public.plot_r2_commit(p_job_id uuid, p_key text, p_bytes bigint)
returns setof text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- Recheck in the same transaction as updating the file pointer.
  if p_key is null or not public.plot_r2_reserve(p_key, p_job_id, p_bytes, 0, 0) then
    raise exception 'plot_r2_commit: stored size does not match the reservation or quota';
  end if;

  update plot.r2_objects set committed = true
   where key = p_key and job_id = p_job_id;
  update plot.jobs set file_key = p_key, file_bytes = p_bytes where id = p_job_id;

  return query select * from public.plot_r2_retire_expired(p_job_id);
end;
$$;

create function public.plot_r2_release(p_job_id uuid, p_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  -- A zero-byte row keeps an obsolete key from being signed again while a
  -- concurrent cleanup request may still be deleting that key.
  update plot.r2_objects set bytes = 0
   where job_id = p_job_id and key = p_key and retired;
$$;
revoke all on function public.plot_r2_release(uuid, text) from public, anon, authenticated;
grant execute on function public.plot_r2_release(uuid, text) to service_role;
