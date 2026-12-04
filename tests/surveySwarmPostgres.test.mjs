import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const enabled = process.env.SURVEY_POSTGRES_INTEGRATION === '1';
const migration = (name) => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');

test('Walkthru quota, confirmed email transfer, and device write grants in PostgreSQL', { skip: !enabled }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-swarm-pg-'));
  const cluster = join(dir, 'db');
  const oldUser = '20000000-0000-4000-8000-000000000001';
  const newUser = '20000000-0000-4000-8000-000000000002';
  const link = '20000000-0000-4000-8000-000000000003';
  const run = (cmd, args, input) => execFileSync(cmd, args, {
    encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, input,
  }).trim();
  const sql = (query) => run('psql', ['-h', dir, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], query);
  let started = false;
  try {
    run('initdb', ['-D', cluster, '-A', 'trust', '-U', 'postgres', '--no-locale']);
    run('pg_ctl', ['-D', cluster, '-l', join(dir, 'log'), '-o', `-k ${dir} -c listen_addresses=''`, '-w', 'start']);
    started = true;
    sql(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create function auth.jwt() returns jsonb language sql stable as
        $$ select coalesce(nullif(current_setting('test.jwt', true), ''), '{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as
        $$ select (auth.jwt()->>'sub')::uuid $$;
      create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, is_anonymous boolean);
      create table auth.sessions (id uuid, user_id uuid, not_after timestamptz);
      create table auth.oauth_consents (user_id uuid, client_id uuid, revoked_at timestamptz);
      create type public.subscription_status as enum ('active', 'trialing', 'past_due', 'canceled');
      create table public.user_subscriptions (
        user_id uuid primary key, tier text, status public.subscription_status, tester_grant boolean,
        stripe_subscription_id text unique, stripe_customer_id text unique, stripe_price_id text,
        current_period_end timestamptz, trial_ends_at timestamptz
      );
      create table public.suite_entitlements (
        stripe_subscription_id text primary key, stripe_customer_id text, stripe_price_id text,
        plan text, status text, email text, current_period_end timestamptz
      );
      create table public.archived_for_downgrade (user_id uuid);
      create function public.handle_downgrade_to_free(uuid) returns void language sql as
        $$ insert into public.archived_for_downgrade values ($1) $$;
      create table public.agent_links (
        id uuid, user_id uuid, agent_name text, user_code text, status text, approved_at timestamptz,
        code_expires_at timestamptz, token_expires_at timestamptz, token_hash text, scopes text[]
      );
      create table public.agent_access (user_id uuid, client_id uuid, can_write boolean);
      create function public.is_agent_session() returns boolean language sql as
        $$ select nullif(auth.jwt()->>'client_id', '') is not null $$;
      create function public.is_guest_session() returns boolean language sql as $$ select false $$;
      ${migration('20261203211621_survey_mcp_device_token_rls')}
      ${migration('20261204010400_walkthru_r2_namespace')}
      ${migration('20261204010400_walkthru_r2_namespace')}
      ${migration('20261204010500_suite_subscription_transfer')}
      ${migration('20261204010200_survey_agent_workspace_consent')}
      create function public.r2_limits() returns bigint language sql as $$ select 5000000000::bigint $$;
    `);

    assert.equal(sql('set role service_role; select max_bytes from walkthru.r2_limits();'), '1500000000');
    assert.equal(sql('select public.r2_limits();'), '5000000000');
    assert.equal(sql("set role service_role; select walkthru.r2_claim_copy('a', 1500000001, 1);"), 'f');
    assert.equal(sql("set role service_role; select walkthru.r2_claim_copy('a', 1500000000, 1);"), 't');
    sql("set role service_role; select walkthru.r2_release('a');");
    assert.equal(sql('select count(*) from walkthru.r2_object_copies;'), '0');
    assert.equal(sql("select has_function_privilege('authenticated', 'walkthru.r2_reserve(bigint,bigint)', 'execute');"), 'f');

    sql(`
      insert into auth.users values ('${oldUser}', 'old@example.com', now(), false), ('${newUser}', 'new@example.com', now(), false);
      insert into public.user_subscriptions (user_id, tier, status, stripe_subscription_id, stripe_customer_id)
        values ('${oldUser}', 'pro', 'active', 'sub', 'cus'), ('${newUser}', 'free', 'canceled', null, null);
      insert into public.suite_entitlements values ('sub', 'cus', 'price', 'suite', 'active', 'new@example.com', null);
      select public.apply_suite_plan('${newUser}');
      select public.apply_suite_plan('${newUser}');
    `);
    assert.equal(sql(`select tier, status, stripe_subscription_id from public.user_subscriptions where user_id = '${oldUser}';`), 'free|canceled|');
    assert.equal(sql(`select tier, status, stripe_subscription_id from public.user_subscriptions where user_id = '${newUser}';`), 'pro|active|sub');
    assert.equal(sql(`select count(*) from public.archived_for_downgrade where user_id = '${oldUser}';`), '1');

    sql(`insert into public.agent_links (id, agent_name, user_code, status, code_expires_at, requested_write)
      values ('${link}', 'Agent', 'CODE1234', 'pending', now() + interval '5 minutes', true);`);
    sql(`set test.jwt = '{"sub":"${newUser}"}'; select public.approve_agent_link('CODE1234', true);
      update public.agent_links set token_hash = 'hash', token_expires_at = now() + interval '5 minutes';`);
    const agent = `set test.jwt = '{"sub":"${newUser}","client_id":"sat:${link}","survey_device_token_hash":"hash"}';`;
    assert.equal(sql(`${agent} select public.agent_can_write();`), 't');
    sql("update public.agent_links set scopes = array['read'];");
    assert.equal(sql(`${agent} select public.agent_can_write();`), 'f');
    sql("update public.agent_links set scopes = array['read', 'write'], status = 'revoked';");
    assert.equal(sql(`${agent} select public.agent_can_write();`), 'f');
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
