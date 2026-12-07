-- Keep Walkthru's copy quotas separate from Survey's public quota tables.
create schema if not exists walkthru;
grant usage on schema walkthru to service_role;

create table if not exists walkthru.r2_object_copies (
  path text primary key,
  size bigint not null check (size >= 0),
  src_etag text,
  claimed_at timestamptz,
  copied_at timestamptz
);
alter table walkthru.r2_object_copies enable row level security;
revoke all on walkthru.r2_object_copies from anon, authenticated;
comment on table walkthru.r2_object_copies is
  'Cloudflare R2 copies of walkthrough-assets objects (KAL-547). size counts against the free-tier cap in r2_claim_copy. service_role only.';

create table if not exists walkthru.r2_usage_daily (
  day date primary key,
  class_a bigint not null default 0,
  class_b bigint not null default 0
);
alter table walkthru.r2_usage_daily enable row level security;
revoke all on walkthru.r2_usage_daily from anon, authenticated;
comment on table walkthru.r2_usage_daily is
  'Cloudflare R2 operations Walkthru made (or, for signed links, at most caused) each UTC day. service_role only.';

create or replace function walkthru.r2_limits()
returns table (max_bytes bigint, max_class_a bigint, max_class_b bigint)
language sql
immutable
set search_path = ''
as $$
  -- Walkthru's share of 80% of the account-wide R2 free tier, shared with Survey and Plot.
  select 1500000000::bigint, 150000::bigint, 1500000::bigint;
$$;

create or replace function walkthru.r2_reserve(p_class_a bigint, p_class_b bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limits record;
  v_a bigint;
  v_b bigint;
  v_day date := (now() at time zone 'utc')::date;
begin
  if coalesce(p_class_a, 0) < 0 or coalesce(p_class_b, 0) < 0 then
    raise exception 'r2_reserve: negative amounts';
  end if;
  perform pg_advisory_xact_lock(hashtext('walkthru.r2_reserve'));
  select * into v_limits from walkthru.r2_limits();
  select coalesce(sum(class_a), 0), coalesce(sum(class_b), 0) into v_a, v_b
    from walkthru.r2_usage_daily where day > v_day - 31;
  if v_a + coalesce(p_class_a, 0) > v_limits.max_class_a
     or v_b + coalesce(p_class_b, 0) > v_limits.max_class_b then
    return false;
  end if;
  insert into walkthru.r2_usage_daily (day, class_a, class_b)
    values (v_day, coalesce(p_class_a, 0), coalesce(p_class_b, 0))
    on conflict (day) do update set
      class_a = walkthru.r2_usage_daily.class_a + excluded.class_a,
      class_b = walkthru.r2_usage_daily.class_b + excluded.class_b;
  return true;
end;
$$;

-- Claims one copy: refused when another copy of the path started less than
-- 15 minutes ago (so two servers never copy the same file), or when its bytes
-- or writes would pass the caps. Otherwise records both and returns true.
create or replace function walkthru.r2_claim_copy(p_path text, p_bytes bigint, p_class_a bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limits record;
  v_a bigint;
  v_bytes bigint;
  v_row walkthru.r2_object_copies%rowtype;
  v_day date := (now() at time zone 'utc')::date;
begin
  if p_path is null or coalesce(p_bytes, -1) < 0 or coalesce(p_class_a, -1) < 0 then
    raise exception 'r2_claim_copy: bad arguments';
  end if;
  perform pg_advisory_xact_lock(hashtext('walkthru.r2_reserve'));
  select * into v_row from walkthru.r2_object_copies where path = p_path;
  if found and v_row.claimed_at is not null and v_row.claimed_at > now() - interval '15 minutes' then
    return false;
  end if;
  select * into v_limits from walkthru.r2_limits();
  select coalesce(sum(class_a), 0) into v_a
    from walkthru.r2_usage_daily where day > v_day - 31;
  select coalesce(sum(size), 0) into v_bytes from walkthru.r2_object_copies;
  if v_a + p_class_a > v_limits.max_class_a
     or v_bytes - coalesce(v_row.size, 0) + p_bytes > v_limits.max_bytes then
    return false;
  end if;
  insert into walkthru.r2_usage_daily (day, class_a, class_b)
    values (v_day, p_class_a, 0)
    on conflict (day) do update set class_a = walkthru.r2_usage_daily.class_a + excluded.class_a;
  insert into walkthru.r2_object_copies (path, size, claimed_at)
    values (p_path, p_bytes, now())
    on conflict (path) do update set
      size = greatest(walkthru.r2_object_copies.size, excluded.size),
      claimed_at = excluded.claimed_at;
  return true;
end;
$$;

-- Ends a claim. Success records the copy's source ETag and true size. A failed
-- first copy leaves nothing in R2, so its row (and reserved bytes) goes away;
-- a failed replacement keeps the older row, which no longer matches Storage
-- and so is never served.
create or replace function walkthru.r2_finish_copy(p_path text, p_ok boolean, p_etag text, p_size bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_ok then
    update walkthru.r2_object_copies
       set src_etag = p_etag, size = p_size, copied_at = now(), claimed_at = null
     where path = p_path;
  else
    delete from walkthru.r2_object_copies where path = p_path and src_etag is null;
    update walkthru.r2_object_copies set claimed_at = null where path = p_path;
  end if;
end;
$$;

-- What the server needs to decide per path, in one round trip: the object's
-- current ETag and size in Storage, whether the R2 copy matches them, and
-- whether a copy is being made right now.
revoke all on function walkthru.r2_limits() from public, anon, authenticated;
revoke all on function walkthru.r2_reserve(bigint, bigint) from public, anon, authenticated;
revoke all on function walkthru.r2_claim_copy(text, bigint, bigint) from public, anon, authenticated;
revoke all on function walkthru.r2_finish_copy(text, boolean, text, bigint) from public, anon, authenticated;
grant execute on function walkthru.r2_limits() to service_role;
grant execute on function walkthru.r2_reserve(bigint, bigint) to service_role;
grant execute on function walkthru.r2_claim_copy(text, bigint, bigint) to service_role;
grant execute on function walkthru.r2_finish_copy(text, boolean, text, bigint) to service_role;

create or replace function walkthru.r2_release(p_path text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from walkthru.r2_object_copies where path = p_path;
$$;

revoke all on function walkthru.r2_release(text) from public, anon, authenticated;
grant execute on function walkthru.r2_release(text) to service_role;
grant select, insert, update, delete on walkthru.r2_object_copies, walkthru.r2_usage_daily to service_role;
