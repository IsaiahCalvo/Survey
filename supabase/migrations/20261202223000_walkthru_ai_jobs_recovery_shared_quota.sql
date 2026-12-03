-- Walkthru #626, #628, #630 companion migration (schema walkthru): AI job
-- recovery, one job per take, and cloud transcription minute holds.
--
-- Companion to IsaiahCalvo/Walkthu PR #640 (replaces #637)
-- (`supabase/migrations/20261202050000_ai_jobs_recovery_shared_quota.sql`),
-- with the Codex recheck fixes. Live Walkthru runs on Survey's database in
-- schema `walkthru`, so migrations in the Walkthru repo never reach live on
-- their own. The statements below are that file's, unchanged.
--
-- What it does, all additive (no job, attempt, transcript or usage row is
-- deleted):
--   - #628: marks older duplicate active jobs `superseded` (keeping the
--     finished or newest one), then adds one-active-job unique indexes per
--     walkthrough + idempotency key and per recording version + output kind.
--   - #626: `walkthru.claim_ai_job` also reclaims due queued/retrying jobs and
--     lapsed-lease running jobs, and fails exhausted stuck ones;
--     `walkthru.renew_ai_job_lease` fences a reclaimed older attempt.
--   - #630: table `walkthru.cloud_transcription_minute_reservations` and the
--     reserve / attach / settle / release functions, all under one advisory
--     lock per account and month. A hold is linked to its job only by the
--     claim winner, only pays for a job of its own account, and is never
--     closed without its usage row. A job that succeeded on cloud has its
--     unposted hold posted as usage when it expires; a running job's hold
--     stays counted only while its lease is live.
-- Every function is SECURITY DEFINER with a fixed search_path, and only
-- service_role may run it.
--
-- A database without schema `walkthru` (fresh local stacks) skips this file
-- cleanly. Safe to run twice.
begin;

do $walkthru_ai_jobs_quota$
begin
  if to_regnamespace('walkthru') is null
     or to_regclass('walkthru.ai_jobs') is null
     or to_regclass('walkthru.ai_job_attempts') is null
     or to_regclass('walkthru.billing_usage_events') is null then
    raise notice 'Walkthru #626/#628/#630 AI jobs and quota skipped: schema walkthru is not in this database';
    return;
  end if;

  execute $sql$
-- Every "never charge twice" path below relies on this index (first added by
-- 20260530104500). Make sure it exists; a no-op where it already does.
create unique index if not exists billing_usage_events_owner_feature_ai_job_uidx
  on walkthru.billing_usage_events (owner_id, feature, ai_job_id)
  where ai_job_id is not null;

-- ── #628: Safe duplicate cleanup before unique index creation ────────────────
-- Keep the completed or newest active row; soft-mark duplicates `superseded`
-- with `superseded_by_job_id` so no job, transcript, or billing usage row is
-- ever deleted. Close any stale `running` attempts on superseded jobs.

with ranked_transcription as (
  select
    id,
    first_value(id) over (
      partition by
        walkthrough_id,
        surface,
        source_table,
        source_id,
        coalesce(source_hash, ''),
        coalesce(target_kind, '')
      order by
        case status
          when 'succeeded' then 0
          when 'running' then 1
          when 'retrying' then 2
          else 3
        end asc,
        completed_at desc nulls last,
        created_at desc,
        id desc
    ) as winner_id,
    row_number() over (
      partition by
        walkthrough_id,
        surface,
        source_table,
        source_id,
        coalesce(source_hash, ''),
        coalesce(target_kind, '')
      order by
        case status
          when 'succeeded' then 0
          when 'running' then 1
          when 'retrying' then 2
          else 3
        end asc,
        completed_at desc nulls last,
        created_at desc,
        id desc
    ) as rn
  from walkthru.ai_jobs
  where surface = 'transcription'
    and status in ('queued', 'running', 'retrying', 'succeeded')
),
superseded_transcription as (
  update walkthru.ai_jobs j
  set
    status = 'superseded',
    superseded_by_job_id = coalesce(j.superseded_by_job_id, r.winner_id),
    completed_at = coalesce(j.completed_at, now()),
    locked_at = null,
    locked_by = null
  from ranked_transcription r
  where j.id = r.id
    and r.rn > 1
  returning j.id
)
update walkthru.ai_job_attempts a
set
  status = 'failed',
  completed_at = coalesce(a.completed_at, now()),
  error_code = coalesce(a.error_code, 'unknown'),
  error_message = coalesce(
    a.error_message,
    'The job failed. Retry or contact support if it continues.'
  )
from superseded_transcription s
where a.job_id = s.id
  and a.status = 'running';

with ranked_idempotency as (
  select
    id,
    first_value(id) over (
      partition by walkthrough_id, surface, idempotency_key
      order by
        case status
          when 'succeeded' then 0
          when 'running' then 1
          when 'retrying' then 2
          else 3
        end asc,
        completed_at desc nulls last,
        created_at desc,
        id desc
    ) as winner_id,
    row_number() over (
      partition by walkthrough_id, surface, idempotency_key
      order by
        case status
          when 'succeeded' then 0
          when 'running' then 1
          when 'retrying' then 2
          else 3
        end asc,
        completed_at desc nulls last,
        created_at desc,
        id desc
    ) as rn
  from walkthru.ai_jobs
  where status in ('queued', 'running', 'retrying', 'succeeded')
),
superseded_idempotency as (
  update walkthru.ai_jobs j
  set
    status = 'superseded',
    superseded_by_job_id = coalesce(j.superseded_by_job_id, r.winner_id),
    completed_at = coalesce(j.completed_at, now()),
    locked_at = null,
    locked_by = null
  from ranked_idempotency r
  where j.id = r.id
    and r.rn > 1
  returning j.id
)
update walkthru.ai_job_attempts a
set
  status = 'failed',
  completed_at = coalesce(a.completed_at, now()),
  error_code = coalesce(a.error_code, 'unknown'),
  error_message = coalesce(
    a.error_message,
    'The job failed. Retry or contact support if it continues.'
  )
from superseded_idempotency s
where a.job_id = s.id
  and a.status = 'running';

-- ── #628: Shared-walkthrough deduplication across editors & modes ───────────

drop index if exists walkthru.ai_jobs_owner_surface_idempotency_active_idx;
drop index if exists walkthru.ai_jobs_walkthrough_source_target_inflight_idx;

create unique index if not exists ai_jobs_walkthrough_surface_idempotency_active_idx
  on walkthru.ai_jobs (walkthrough_id, surface, idempotency_key)
  where status in ('queued', 'running', 'retrying', 'succeeded');

create unique index if not exists ai_jobs_walkthrough_source_target_active_idx
  on walkthru.ai_jobs (
    walkthrough_id,
    surface,
    source_table,
    source_id,
    coalesce(source_hash, ''),
    coalesce(target_kind, '')
  )
  where surface = 'transcription'
    and status in ('queued', 'running', 'retrying', 'succeeded');

-- ── #626: Recover stuck queued, due retrying, and expired-lease running jobs ─

create or replace function walkthru.claim_ai_job(
  p_worker_id text,
  p_job_id uuid default null,
  p_lease_seconds integer default 300
)
returns table(job jsonb, attempt jsonb)
language plpgsql
security definer
set search_path = pg_catalog, walkthru, pg_temp
as $$
declare
  v_job walkthru.ai_jobs%rowtype;
  v_attempt walkthru.ai_job_attempts%rowtype;
  v_lease_seconds integer := greatest(coalesce(p_lease_seconds, 300), 60);
  v_lease_cutoff timestamptz := now() - make_interval(secs => v_lease_seconds);
begin
  if nullif(trim(coalesce(p_worker_id, '')), '') is null then
    raise exception 'worker id is required';
  end if;

  -- Fail exhausted stuck jobs so callers are never permanently locked out.
  with exhausted as (
    update walkthru.ai_jobs j
    set
      status = 'failed',
      locked_at = null,
      locked_by = null,
      completed_at = coalesce(j.completed_at, now()),
      error_code = coalesce(j.error_code, 'unknown'),
      error_message = coalesce(
        j.error_message,
        'The job failed. Retry or contact support if it continues.'
      )
    where (p_job_id is null or j.id = p_job_id)
      and j.attempts >= j.max_attempts
      and (
        (j.status in ('queued', 'retrying') and j.run_after <= now())
        or (j.status = 'running' and (j.locked_at is null or j.locked_at < v_lease_cutoff))
      )
    returning j.id
  )
  update walkthru.ai_job_attempts a
  set
    status = 'failed',
    completed_at = coalesce(a.completed_at, now()),
    error_code = coalesce(a.error_code, 'unknown'),
    error_message = coalesce(
      a.error_message,
      'The job failed. Retry or contact support if it continues.'
    )
  from exhausted e
  where a.job_id = e.id
    and a.status = 'running';

  with candidate as (
    select id
    from walkthru.ai_jobs
    where (p_job_id is null or id = p_job_id)
      and attempts < max_attempts
      and (
        (
          status in ('queued', 'retrying')
          and run_after <= now()
          and (locked_at is null or locked_at < v_lease_cutoff)
        )
        or (
          status = 'running'
          and (locked_at is null or locked_at < v_lease_cutoff)
        )
      )
    order by run_after asc, created_at asc
    for update skip locked
    limit 1
  ),
  claimed as (
    update walkthru.ai_jobs j
    set
      status = 'running',
      attempts = j.attempts + 1,
      locked_at = now(),
      locked_by = p_worker_id,
      started_at = coalesce(j.started_at, now()),
      completed_at = null,
      canceled_at = null,
      error_code = null,
      error_message = null
    from candidate c
    where j.id = c.id
    returning j.*
  )
  select * into v_job from claimed;

  if not found then
    return;
  end if;

  -- Close any prior attempt left running after a lease expiry.
  update walkthru.ai_job_attempts
  set
    status = 'failed',
    completed_at = coalesce(completed_at, now()),
    error_code = coalesce(error_code, 'provider_timeout'),
    error_message = coalesce(error_message, 'The provider timed out. Retry in a moment.')
  where job_id = v_job.id
    and status = 'running';

  insert into walkthru.ai_job_attempts (
    job_id,
    owner_id,
    organization_id,
    walkthrough_id,
    surface,
    attempt_number,
    worker_id,
    provider_name,
    provider_model,
    provider_request_id,
    status,
    metadata
  )
  values (
    v_job.id,
    v_job.owner_id,
    v_job.organization_id,
    v_job.walkthrough_id,
    v_job.surface,
    v_job.attempts,
    p_worker_id,
    v_job.provider_name,
    v_job.provider_model,
    v_job.provider_request_id,
    'running',
    jsonb_build_object('claimedAt', now())
  )
  returning * into v_attempt;

  return query select to_jsonb(v_job), to_jsonb(v_attempt);
end;
$$;

-- Server-role only: preserve 20260603143000_lock_down_ai_job_client_writes.sql.
revoke all on function walkthru.claim_ai_job(text, uuid, integer) from public, anon, authenticated;
grant execute on function walkthru.claim_ai_job(text, uuid, integer) to service_role;

-- ── #630: Per-account cloud transcription minute reservations ────────────────

create table if not exists walkthru.cloud_transcription_minute_reservations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  ai_job_id uuid references walkthru.ai_jobs(id) on delete set null,
  billing_month date not null,
  reserved_seconds integer not null check (reserved_seconds > 0),
  settled_seconds integer check (settled_seconds is null or settled_seconds >= 0),
  status text not null default 'reserved'
    check (status in ('reserved', 'settled', 'released')),
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists cloud_transcription_minute_reservations_owner_month_idx
  on walkthru.cloud_transcription_minute_reservations (owner_id, billing_month, status, expires_at);

create unique index if not exists cloud_transcription_minute_reservations_job_active_idx
  on walkthru.cloud_transcription_minute_reservations (ai_job_id)
  where ai_job_id is not null and status = 'reserved';

create or replace function walkthru.set_cloud_transcription_minute_reservations_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists set_cloud_transcription_minute_reservations_updated_at
  on walkthru.cloud_transcription_minute_reservations;
create trigger set_cloud_transcription_minute_reservations_updated_at
  before update on walkthru.cloud_transcription_minute_reservations
  for each row execute function walkthru.set_cloud_transcription_minute_reservations_updated_at();

alter table walkthru.cloud_transcription_minute_reservations enable row level security;

drop policy if exists cloud_transcription_minute_reservations_owner_select
  on walkthru.cloud_transcription_minute_reservations;
create policy cloud_transcription_minute_reservations_owner_select
  on walkthru.cloud_transcription_minute_reservations
  for select
  to authenticated
  using (owner_id = (select auth.uid()));

revoke all on walkthru.cloud_transcription_minute_reservations from anon, authenticated;
grant select on walkthru.cloud_transcription_minute_reservations to authenticated;
grant select, insert, update, delete on walkthru.cloud_transcription_minute_reservations to service_role;

-- ── Lease fencing for reclaimed attempts ─────────────────────────────────────

create or replace function walkthru.renew_ai_job_lease(
  p_job_id uuid,
  p_attempt_id uuid,
  p_worker_id text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, walkthru, pg_temp
as $$
declare
  v_job walkthru.ai_jobs%rowtype;
  v_attempt walkthru.ai_job_attempts%rowtype;
  v_now timestamptz := now();
begin
  if p_job_id is null or p_attempt_id is null then
    return false;
  end if;

  select * into v_job
  from walkthru.ai_jobs
  where id = p_job_id
  for update;

  if not found or v_job.status <> 'running' then
    return false;
  end if;

  if p_worker_id is not null and v_job.locked_by is distinct from p_worker_id then
    return false;
  end if;

  select * into v_attempt
  from walkthru.ai_job_attempts
  where id = p_attempt_id
  for update;

  if not found
     or v_attempt.job_id <> p_job_id
     or v_attempt.status <> 'running'
     or v_attempt.attempt_number <> v_job.attempts then
    return false;
  end if;

  update walkthru.ai_jobs
  set locked_at = v_now
  where id = p_job_id;

  -- Keep any active minute reservation TTL fresh while this job is still working.
  update walkthru.cloud_transcription_minute_reservations
  set expires_at = greatest(expires_at, v_now + interval '15 minutes')
  where ai_job_id = p_job_id
    and status = 'reserved';

  return true;
end;
$$;

revoke all on function walkthru.renew_ai_job_lease(uuid, uuid, text) from public, anon, authenticated;
grant execute on function walkthru.renew_ai_job_lease(uuid, uuid, text) to service_role;

-- ── #630: Single-lock, single-snapshot reservation & atomic settlement ──────

create or replace function walkthru.reserve_cloud_transcription_minutes(
  p_owner_id uuid,
  p_requested_seconds integer,
  p_monthly_limit_seconds integer,
  p_count_limit integer default null,
  p_ai_job_id uuid default null,
  p_ttl_seconds integer default 900
)
returns table(ok boolean, reservation_id uuid, reason text)
language plpgsql
security definer
set search_path = pg_catalog, walkthru, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_month_start timestamptz := date_trunc('month', v_now at time zone 'UTC') at time zone 'UTC';
  v_billing_month date := (v_month_start at time zone 'UTC')::date;
  v_requested integer := greatest(1, coalesce(p_requested_seconds, 0));
  v_ttl_seconds integer := greatest(60, coalesce(p_ttl_seconds, 900));
  v_used_seconds bigint := 0;
  v_used_count integer := 0;
  v_reserved_seconds bigint := 0;
  v_reserved_count integer := 0;
  v_reservation_id uuid;
begin
  if p_owner_id is null then
    return query select false, null::uuid, 'Account reference is required.'::text;
    return;
  end if;

  if p_monthly_limit_seconds is not null and p_monthly_limit_seconds <= 0 then
    return query select false, null::uuid, 'Cloud transcription is not included on this plan.'::text;
    return;
  end if;

  -- Serialize reserve, attach, settle, and release per account & billing month.
  perform pg_advisory_xact_lock(
    hashtextextended('cloud_transcription_minutes:' || p_owner_id::text || ':' || v_billing_month::text, 0)
  );

  -- A hold whose job already succeeded on cloud but never got its usage row
  -- (both settlement paths failed) is the durable record of that charge: post
  -- it as usage once it expires instead of dropping it. A job that finished
  -- offline (Auto fell back, or reused offline output) owes nothing.
  with unposted as (
    select r.id, r.owner_id, r.ai_job_id, r.reserved_seconds,
           j.organization_id, j.source_id, j.source_table, j.provider_profile
    from walkthru.cloud_transcription_minute_reservations r
    join walkthru.ai_jobs j on j.id = r.ai_job_id
    where r.owner_id = p_owner_id
      and r.billing_month = v_billing_month
      and r.status = 'reserved'
      and r.expires_at <= v_now
      and j.status = 'succeeded'
      and j.owner_id = r.owner_id
      and j.result ->> 'transcriptionProvider' = 'cloud'
  ),
  posted_usage as (
    insert into walkthru.billing_usage_events (
      owner_id, organization_id, feature, quantity, unit,
      source_id, source_table, ai_job_id, provider_profile, metadata
    )
    select
      u.owner_id, u.organization_id, 'cloud_transcription', u.reserved_seconds, 'seconds',
      u.source_id, u.source_table, u.ai_job_id, u.provider_profile,
      jsonb_build_object('postedFromReservation', u.id)
    from unposted u
    on conflict do nothing
    returning ai_job_id
  )
  update walkthru.cloud_transcription_minute_reservations r
  set
    status = 'settled',
    settled_seconds = coalesce(r.settled_seconds, r.reserved_seconds),
    updated_at = v_now
  from unposted u
  where r.id = u.id;

  -- Release expired holds ONLY when they are not linked to a live job. A
  -- running job renews its lease while the provider works, so one whose lease
  -- lapsed is dead and its hold stops counting; a retry reserves afresh.
  update walkthru.cloud_transcription_minute_reservations r
  set
    status = 'released',
    settled_seconds = 0,
    updated_at = v_now
  where r.owner_id = p_owner_id
    and r.billing_month = v_billing_month
    and r.status = 'reserved'
    and r.expires_at <= v_now
    and (
      r.ai_job_id is null
      or not exists (
        select 1
        from walkthru.ai_jobs j
        where j.id = r.ai_job_id
          and (
            j.status in ('queued', 'retrying')
            or (
              j.status = 'running'
              and j.locked_at is not null
              and j.locked_at > v_now - interval '300 seconds'
            )
          )
      )
    );

  -- Read posted usage and active holds in ONE single statement so both tables
  -- are evaluated against the same consistent snapshot under Read Committed.
  -- When reserving to retry a specific job, skip that job's earlier hold only
  -- while its lease has lapsed (the attempt that took it is dead). A job with
  -- a live lease keeps its hold counted, so a concurrent retry can't overspend.
  with posted as (
    select
      coalesce(sum(b.quantity), 0)::bigint as used_seconds,
      count(*)::integer as used_count
    from walkthru.billing_usage_events b
    where b.owner_id = p_owner_id
      and b.feature = 'cloud_transcription'
      and b.created_at >= v_month_start
  ),
  active_holds as (
    select
      coalesce(sum(r.reserved_seconds), 0)::bigint as reserved_seconds,
      count(*)::integer as reserved_count
    from walkthru.cloud_transcription_minute_reservations r
    left join walkthru.ai_jobs j on j.id = r.ai_job_id
    where r.owner_id = p_owner_id
      and r.billing_month = v_billing_month
      and r.status = 'reserved'
      and (
        p_ai_job_id is null
        or r.ai_job_id is distinct from p_ai_job_id
        or exists (
          select 1
          from walkthru.ai_jobs lj
          where lj.id = p_ai_job_id
            and lj.status = 'running'
            and lj.locked_at is not null
            and lj.locked_at > v_now - interval '300 seconds'
        )
      )
      and (
        r.expires_at > v_now
        or (j.id is not null and j.status in ('queued', 'retrying'))
        or (
          j.id is not null
          and j.status = 'running'
          and j.locked_at is not null
          and j.locked_at > v_now - interval '300 seconds'
        )
      )
      and (
        r.ai_job_id is null
        or not exists (
          select 1
          from walkthru.billing_usage_events b
          where b.owner_id = p_owner_id
            and b.feature = 'cloud_transcription'
            and b.ai_job_id = r.ai_job_id
        )
      )
  )
  select
    posted.used_seconds,
    posted.used_count,
    active_holds.reserved_seconds,
    active_holds.reserved_count
  into
    v_used_seconds,
    v_used_count,
    v_reserved_seconds,
    v_reserved_count
  from posted, active_holds;

  if p_count_limit is not null and (v_used_count + v_reserved_count) >= p_count_limit then
    return query select
      false,
      null::uuid,
      format('Free accounts include %s cloud transcriptions total.', p_count_limit)::text;
    return;
  end if;

  if p_monthly_limit_seconds is not null
     and (v_used_seconds + v_reserved_seconds + v_requested) > p_monthly_limit_seconds then
    return query select
      false,
      null::uuid,
      'Monthly cloud transcription limit reached for this plan.'::text;
    return;
  end if;

  -- The new hold stays unlinked: it is linked to the job (and an older hold
  -- for the job released) only by attach, after this request wins the claim.
  insert into walkthru.cloud_transcription_minute_reservations (
    owner_id,
    ai_job_id,
    billing_month,
    reserved_seconds,
    status,
    expires_at
  )
  values (
    p_owner_id,
    null,
    v_billing_month,
    v_requested,
    'reserved',
    v_now + make_interval(secs => v_ttl_seconds)
  )
  returning id into v_reservation_id;

  return query select true, v_reservation_id, null::text;
end;
$$;

drop function if exists walkthru.attach_cloud_transcription_reservation_job(uuid, uuid);

-- Link a hold to the job only for the attempt that holds the job now. Called
-- after a successful claim, so a request that lost the claim never touches the
-- winner's hold; it just releases its own.
create or replace function walkthru.attach_cloud_transcription_reservation_job(
  p_reservation_id uuid,
  p_ai_job_id uuid,
  p_attempt_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, walkthru, pg_temp
as $$
declare
  v_owner_id uuid;
  v_billing_month date;
  v_now timestamptz := now();
begin
  if p_reservation_id is null or p_ai_job_id is null or p_attempt_id is null then
    return false;
  end if;

  select owner_id, billing_month
  into v_owner_id, v_billing_month
  from walkthru.cloud_transcription_minute_reservations
  where id = p_reservation_id;

  if not found then
    return false;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('cloud_transcription_minutes:' || v_owner_id::text || ':' || v_billing_month::text, 0)
  );

  if not exists (
    select 1
    from walkthru.ai_jobs j
    join walkthru.ai_job_attempts a
      on a.job_id = j.id
     and a.attempt_number = j.attempts
    where j.id = p_ai_job_id
      and j.owner_id = v_owner_id
      and j.status = 'running'
      and a.id = p_attempt_id
      and a.status = 'running'
  ) then
    return false;
  end if;

  -- An older hold on this job belongs to an attempt that lost its lease.
  update walkthru.cloud_transcription_minute_reservations
  set
    status = 'released',
    settled_seconds = 0,
    updated_at = v_now
  where ai_job_id = p_ai_job_id
    and status = 'reserved'
    and id <> p_reservation_id;

  update walkthru.cloud_transcription_minute_reservations
  set
    ai_job_id = p_ai_job_id,
    updated_at = v_now
  where id = p_reservation_id
    and status = 'reserved';

  return found;
end;
$$;

-- Replace any 3-arg draft signature cleanly with the atomic handoff signature.
drop function if exists walkthru.settle_cloud_transcription_minutes(uuid, integer, uuid);

create or replace function walkthru.settle_cloud_transcription_minutes(
  p_reservation_id uuid,
  p_actual_seconds integer,
  p_ai_job_id uuid default null,
  p_organization_id uuid default null,
  p_source_id uuid default null,
  p_source_table text default null,
  p_provider_name text default null,
  p_provider_model text default null,
  p_provider_profile text default null,
  p_provider_request_id text default null,
  p_metadata jsonb default null
)
returns table(ok boolean, settled boolean, usage_recorded boolean, reason text)
language plpgsql
security definer
set search_path = pg_catalog, walkthru, pg_temp
as $$
declare
  v_res walkthru.cloud_transcription_minute_reservations%rowtype;
  v_actual_seconds integer := greatest(0, coalesce(p_actual_seconds, 0));
  v_job_id uuid;
  v_usage_recorded boolean := false;
  v_now timestamptz := now();
begin
  if p_reservation_id is null then
    return query select false, false, false, 'Reservation id is required.'::text;
    return;
  end if;

  select * into v_res
  from walkthru.cloud_transcription_minute_reservations
  where id = p_reservation_id;

  if not found then
    return query select false, false, false, 'Reservation not found.'::text;
    return;
  end if;

  -- Take the EXACT same per-account-per-month advisory lock as reserve so
  -- posting usage and settling the hold happen atomically with zero gap or overlap.
  perform pg_advisory_xact_lock(
    hashtextextended('cloud_transcription_minutes:' || v_res.owner_id::text || ':' || v_res.billing_month::text, 0)
  );

  select * into v_res
  from walkthru.cloud_transcription_minute_reservations
  where id = p_reservation_id
  for update;

  v_job_id := coalesce(p_ai_job_id, v_res.ai_job_id);

  if v_res.status = 'settled' then
    return query select true, true, true, null::text;
    return;
  end if;

  -- A hold only ever pays for a job of its own account.
  if v_job_id is not null and not exists (
    select 1 from walkthru.ai_jobs j
    where j.id = v_job_id and j.owner_id = v_res.owner_id
  ) then
    return query select false, false, false,
      'This hold belongs to another account''s transcription.'::text;
    return;
  end if;

  if p_source_table is not null then
    insert into walkthru.billing_usage_events (
      owner_id,
      organization_id,
      feature,
      quantity,
      unit,
      source_id,
      source_table,
      ai_job_id,
      provider_name,
      provider_model,
      provider_profile,
      provider_request_id,
      metadata
    )
    values (
      v_res.owner_id,
      p_organization_id,
      'cloud_transcription',
      v_actual_seconds,
      'seconds',
      p_source_id,
      p_source_table,
      v_job_id,
      nullif(left(trim(coalesce(p_provider_name, '')), 160), ''),
      nullif(left(trim(coalesce(p_provider_model, '')), 160), ''),
      nullif(left(trim(coalesce(p_provider_profile, '')), 160), ''),
      nullif(left(trim(coalesce(p_provider_request_id, '')), 160), ''),
      coalesce(p_metadata, '{}'::jsonb)
    )
    on conflict do nothing;
  end if;

  -- Never close a hold without its usage row: that would drop the charge from
  -- the cap. A usage row may already exist from the worker's fallback insert.
  v_usage_recorded := v_job_id is not null and exists (
    select 1
    from walkthru.billing_usage_events b
    where b.owner_id = v_res.owner_id
      and b.feature = 'cloud_transcription'
      and b.ai_job_id = v_job_id
  );
  if not v_usage_recorded then
    return query select false, false, false,
      'Cloud transcription usage was not recorded; the hold stays counted.'::text;
    return;
  end if;

  update walkthru.cloud_transcription_minute_reservations
  set
    status = 'settled',
    settled_seconds = v_actual_seconds,
    ai_job_id = v_job_id,
    updated_at = v_now
  where id = p_reservation_id
    and status in ('reserved', 'released');

  return query select true, true, v_usage_recorded, null::text;
end;
$$;

create or replace function walkthru.release_cloud_transcription_minutes(
  p_reservation_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, walkthru, pg_temp
as $$
declare
  v_owner_id uuid;
  v_billing_month date;
begin
  if p_reservation_id is null then
    return;
  end if;

  select owner_id, billing_month
  into v_owner_id, v_billing_month
  from walkthru.cloud_transcription_minute_reservations
  where id = p_reservation_id;

  if not found then
    return;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('cloud_transcription_minutes:' || v_owner_id::text || ':' || v_billing_month::text, 0)
  );

  update walkthru.cloud_transcription_minute_reservations
  set
    status = 'released',
    settled_seconds = 0,
    updated_at = now()
  where id = p_reservation_id
    and status = 'reserved';
end;
$$;

revoke all on function walkthru.reserve_cloud_transcription_minutes(uuid, integer, integer, integer, uuid, integer) from public, anon, authenticated;
grant execute on function walkthru.reserve_cloud_transcription_minutes(uuid, integer, integer, integer, uuid, integer) to service_role;

revoke all on function walkthru.attach_cloud_transcription_reservation_job(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function walkthru.attach_cloud_transcription_reservation_job(uuid, uuid, uuid) to service_role;

revoke all on function walkthru.settle_cloud_transcription_minutes(uuid, integer, uuid, uuid, uuid, text, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function walkthru.settle_cloud_transcription_minutes(uuid, integer, uuid, uuid, uuid, text, text, text, text, text, jsonb) to service_role;

revoke all on function walkthru.release_cloud_transcription_minutes(uuid) from public, anon, authenticated;
grant execute on function walkthru.release_cloud_transcription_minutes(uuid) to service_role;
$sql$;
end;
$walkthru_ai_jobs_quota$;

notify pgrst, 'reload schema';

commit;
