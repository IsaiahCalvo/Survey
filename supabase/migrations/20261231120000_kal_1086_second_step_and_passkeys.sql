-- KAL-1086: a second step at sign-in (a code from an authenticator app) and
-- passkeys, for the one Kal Voe account.
--
-- Supabase Auth hands out a working token as soon as the password is right,
-- and only marks it "aal1": it leaves the asking for the code to us. So the
-- database itself refuses such a token until the code is in:
--
--   * check_agent_request (runs before every PostgREST request, every schema)
--   * a restrictive storage policy
--   * restrictive read policies on what Realtime sends out, which does not go
--     through PostgREST
--   * the edge functions check the same rule (_shared/secondStep.ts)
--
-- A sign-in with a passkey is complete by itself: the device already asked for
-- a face, a finger or its PIN. Auth calls it aal1 too, so its method is read.
--
-- Outside AI agents hold the person's own token. As with the password, email
-- and consents (20261022020200), they must not add a passkey or a second step
-- of their own: the person's app says so first with begin_auth_change.

-- 1. Is this sign-in finished? ------------------------------------------------

create or replace function public.second_step_done()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null then true
    when auth.jwt() ->> 'aal' = 'aal2' then true
    -- An agent was let in by a finished sign-in, and has guards of its own.
    when coalesce(auth.jwt() ->> 'client_id', '') <> '' then true
    when coalesce(auth.jwt() -> 'amr', '[]'::jsonb) @> '[{"method":"passkey"}]'::jsonb then true
    else not exists (
      select 1 from auth.mfa_factors f
       where f.user_id = auth.uid() and f.status = 'verified'
    )
  end;
$$;

revoke all on function public.second_step_done() from public;
grant execute on function public.second_step_done() to anon, authenticated, service_role;

-- Same as 20261112210000_kal_voe_login_only_apps.sql, plus the second step for
-- people. Only the recovery code is open before it.
create or replace function public.check_agent_request()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'client_id', '') = '' then
    if not public.second_step_done()
       and coalesce(current_setting('request.path', true), '') <> '/rpc/use_recovery_code' then
      raise exception 'second_step_needed' using errcode = '42501',
        hint = 'Enter the code from your authenticator app to finish signing in.';
    end if;
    return;
  end if;
  if public.is_login_only_token() then
    raise exception 'This app can only sign you in. It cannot use Survey data.'
      using errcode = '42501';
  end if;
  if not public.agent_session_ok() then
    raise exception 'This AI agent was removed. The person must let it in again.'
      using errcode = '42501';
  end if;
  if current_setting('transaction_read_only', true) <> 'on'
     and coalesce(current_setting('request.path', true), '') <> '/rpc/agent_rate_hit'
     and not public.agent_can_write() then
    raise exception 'This AI agent can only read. The person can let it make changes when they let it in.'
      using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.check_agent_request() from public;
grant execute on function public.check_agent_request() to anon, authenticated, service_role;

do $$
declare
  v_table regclass;
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists "Second step before files" on storage.objects';
    execute 'create policy "Second step before files" on storage.objects as restrictive
               for all to authenticated
               using ((select public.second_step_done()))
               with check ((select public.second_step_done()))';
  end if;
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "Second step before live updates" on realtime.messages';
    execute 'create policy "Second step before live updates" on realtime.messages as restrictive
               for all to authenticated
               using ((select public.second_step_done()))
               with check ((select public.second_step_done()))';
  end if;
  for v_table in
    select format('%I.%I', schemaname, tablename)::regclass
      from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname in ('public', 'walkthru', 'plot')
  loop
    execute format('drop policy if exists "Second step before live updates" on %s', v_table);
    execute format('create policy "Second step before live updates" on %s as restrictive
                      for select to authenticated using ((select public.second_step_done()))', v_table);
  end loop;
end $$;

-- 2. Only the person adds a passkey or a second step --------------------------

alter table public.auth_change_intents drop constraint if exists auth_change_intents_action_check;
alter table public.auth_change_intents add constraint auth_change_intents_action_check
  check (action in ('password', 'email', 'consent', 'passkey', 'second_step', 'identity'));

-- A computer left open must not gain another way in. The app asks the person to
-- sign in again, then does it.
create or replace function public.signed_in_lately()
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) way
     where to_timestamp((way ->> 'timestamp')::bigint) > now() - interval '1 hour'
  );
$$;

revoke all on function public.signed_in_lately() from public, anon, authenticated;

create or replace function public.begin_auth_change(p_action text, p_user_id uuid default null, p_target text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if p_action not in ('password', 'email', 'consent', 'passkey', 'second_step', 'identity') then
    raise exception 'unknown account change' using errcode = '22023';
  end if;
  if (p_action = 'consent') <> (coalesce(p_target, '') <> '') then
    raise exception 'a consent names its agent; nothing else does' using errcode = '22023';
  end if;
  if auth.role() = 'service_role' and p_user_id is not null then
    v_user := p_user_id;
  elsif v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  elsif public.is_agent_session() then
    raise exception 'agents cannot change the account' using errcode = '42501';
  elsif p_action in ('passkey', 'second_step') and not public.signed_in_lately() then
    raise exception 'sign_in_again' using errcode = '42501',
      hint = 'Adding or removing a way to sign in needs a sign-in from the last hour.';
  end if;
  insert into public.auth_change_intents (user_id, action, target, created_at)
  values (v_user, p_action, coalesce(p_target, ''), now())
  on conflict (user_id, action, target) do update set created_at = excluded.created_at;
end;
$$;

revoke all on function public.begin_auth_change(text, uuid, text) from public, anon;
grant execute on function public.begin_auth_change(text, uuid, text) to authenticated, service_role;

-- Same as 20261022020200, but a passkey may take longer: the device's own window
-- is open in between, and Auth itself waits five minutes for it. Linking Google
-- or Microsoft goes over their own pages.
create or replace function public.take_auth_change_intent(p_user_id uuid, p_action text, p_target text default '')
returns boolean
language sql
security definer
set search_path = ''
as $$
  with used as (
    delete from public.auth_change_intents
     where user_id = p_user_id and action = p_action and target = p_target
       and created_at > now() - case p_action
         when 'passkey' then interval '6 minutes'
         when 'identity' then interval '15 minutes'
         else interval '2 minutes' end
    returning 1
  )
  select exists (select 1 from used);
$$;

revoke all on function public.take_auth_change_intent(uuid, text, text) from public, anon, authenticated;

-- One function for both tables: 'passkey' or 'second_step' is the argument.
-- Support that takes off a lost authenticator app calls
-- begin_auth_change('second_step', <user id>) as the service role first.
create or replace function public.guard_sign_in_way()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    -- Deleting the account takes these with it, and Auth clears an
    -- authenticator app that was never proven by itself.
    if not exists (select 1 from auth.users u where u.id = old.user_id)
       or to_jsonb(old) ->> 'status' = 'unverified'
       or coalesce(current_setting('kalvoe.recovery_for', true), '') = old.user_id::text then
      return old;
    end if;
    if not public.take_auth_change_intent(old.user_id, tg_argv[0]) then
      raise exception 'account_change_needs_the_person' using errcode = '42501';
    end if;
    return old;
  end if;
  if not public.take_auth_change_intent(new.user_id, tg_argv[0]) then
    raise exception 'account_change_needs_the_person' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_sign_in_way() from public, anon, authenticated;

do $$
begin
  if to_regclass('auth.webauthn_credentials') is not null
     and not exists (select 1 from pg_trigger where tgname = 'guard_passkey' and tgrelid = to_regclass('auth.webauthn_credentials')) then
    create trigger guard_passkey
      before insert or delete on auth.webauthn_credentials
      for each row execute function public.guard_sign_in_way('passkey');
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'guard_second_step' and tgrelid = 'auth.mfa_factors'::regclass) then
    create trigger guard_second_step
      before insert or delete on auth.mfa_factors
      for each row execute function public.guard_sign_in_way('second_step');
  end if;
end;
$$;

-- Auth itself lets a password alone do two more things, both of which outlive a
-- new password. With two-step sign-in on, they need the finished sign-in too.

-- Google or Microsoft added to the account, or taken off it. Auth adds one by
-- itself when its own check says the email is the account's: that one passes.
create or replace function public.guard_linked_sign_in()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row auth.identities := case when tg_op = 'DELETE' then old else new end;
begin
  if v_row.provider not in ('email', 'phone')
     and exists (select 1 from auth.users u where u.id = v_row.user_id)
     and exists (select 1 from auth.mfa_factors f where f.user_id = v_row.user_id and f.status = 'verified')
     and not (tg_op = 'INSERT' and exists (
       select 1 from auth.users u
        where u.id = v_row.user_id
          and lower(u.email) = lower(v_row.identity_data ->> 'email')
          and v_row.identity_data ->> 'email_verified' = 'true'))
     and not public.take_auth_change_intent(v_row.user_id, 'identity') then
    raise exception 'account_change_needs_the_person' using errcode = '42501';
  end if;
  return v_row;
end;
$$;

revoke all on function public.guard_linked_sign_in() from public, anon, authenticated;

-- An AI agent let in before gets in again with no question, so the page asks
-- for that one request first (src/home/AgentLinkPage.jsx).
create or replace function public.guard_agent_sign_in()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from auth.mfa_factors f where f.user_id = new.user_id and f.status = 'verified')
     and not public.take_auth_change_intent(new.user_id, 'consent', new.authorization_id) then
    raise exception 'account_change_needs_the_person' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_agent_sign_in() from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'guard_linked_sign_in' and tgrelid = 'auth.identities'::regclass) then
    create trigger guard_linked_sign_in
      before insert or delete on auth.identities
      for each row execute function public.guard_linked_sign_in();
  end if;
  if to_regclass('auth.oauth_authorizations') is not null
     and not exists (select 1 from pg_trigger where tgname = 'guard_agent_sign_in' and tgrelid = to_regclass('auth.oauth_authorizations')) then
    create trigger guard_agent_sign_in
      before update on auth.oauth_authorizations
      for each row when (new.status::text = 'approved' and old.status::text <> 'approved')
      execute function public.guard_agent_sign_in();
  end if;
end;
$$;

-- 3. The recovery code, for a lost phone --------------------------------------
-- One per person, shown once, kept as a hash. It turns the second step off, so
-- the password (or Google, or Microsoft) alone signs in again.

create table if not exists public.auth_recovery_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code_hash bytea not null,
  made_at timestamptz not null default now(),
  tries integer not null default 0,
  tries_since timestamptz not null default now()
);

alter table public.auth_recovery_codes enable row level security;
revoke all on table public.auth_recovery_codes from public, anon, authenticated;
grant all on table public.auth_recovery_codes to service_role;

create or replace function public.make_recovery_code()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- No 0, 1, I or O: people copy it from paper.
  c_letters constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes bytea := extensions.gen_random_bytes(20);
  v_code text := '';
begin
  if auth.uid() is null or public.is_agent_session() or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'second_step_needed' using errcode = '42501';
  end if;
  if not public.signed_in_lately() then
    raise exception 'sign_in_again' using errcode = '42501';
  end if;
  for i in 0..19 loop
    v_code := v_code || substr(c_letters, 1 + (get_byte(v_bytes, i) % 32), 1);
  end loop;
  insert into public.auth_recovery_codes (user_id, code_hash)
  values (auth.uid(), sha256(convert_to(v_code, 'UTF8')))
  on conflict (user_id) do update
    set code_hash = excluded.code_hash, made_at = now(), tries = 0, tries_since = now();
  return regexp_replace(v_code, '(.{5})(?=.)', '\1-', 'g');
end;
$$;

revoke all on function public.make_recovery_code() from public, anon;
grant execute on function public.make_recovery_code() to authenticated, service_role;

-- 'ok', 'wrong' or 'wait' (five wrong tries in an hour). It answers instead of
-- raising, so that a wrong try is counted.
create or replace function public.use_recovery_code(p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row public.auth_recovery_codes;
begin
  if v_user is null or public.is_agent_session() then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- Used already, and the answer was lost on the way.
  if public.second_step_done() then return 'ok'; end if;
  select * into v_row from public.auth_recovery_codes where user_id = v_user for update;
  if not found then return 'wrong'; end if;
  -- The right code always works: wrong tries by somebody else must not keep the
  -- person out. It is 100 random bits, so nobody guesses it.
  if v_row.code_hash <> sha256(convert_to(
       upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g')), 'UTF8')) then
    if v_row.tries_since < now() - interval '1 hour' then
      v_row.tries := 0;
      v_row.tries_since := now();
    end if;
    if v_row.tries >= 5 then return 'wait'; end if;
    update public.auth_recovery_codes
       set tries = v_row.tries + 1, tries_since = v_row.tries_since where user_id = v_user;
    return 'wrong';
  end if;
  perform set_config('kalvoe.recovery_for', v_user::text, true);
  delete from auth.mfa_factors where user_id = v_user;
  delete from public.auth_recovery_codes where user_id = v_user;
  return 'ok';
end;
$$;

revoke all on function public.use_recovery_code(text) from public, anon;
grant execute on function public.use_recovery_code(text) to authenticated, service_role;

notify pgrst, 'reload config';
notify pgrst, 'reload schema';
