// KAL-1047: each plan's storage, on a throwaway PostgreSQL cluster with the
// real migration file (same harness style as deletedAccountProfilePostgres).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const RUN = process.env.SURVEY_POSTGRES_INTEGRATION === '1';
const MIGRATION = 'supabase/migrations/20261229080000_kal_1047_plan_limits.sql';
const ENV = { ...process.env, LC_ALL: 'C' };
const GB = 1024 ** 3;

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

test('KAL-1047: Enterprise has 100 GB a seat and the Suite has the 100 GB kalvoe.com names', {
  skip: !RUN && 'set SURVEY_POSTGRES_INTEGRATION=1 to run disposable PostgreSQL verification',
  timeout: 90_000,
}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-plan-limits-'));
  const port = await freePort();
  const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', env: ENV, stdio: 'pipe' }).trim();
  const sql = (text) => run('psql', ['-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atqc', text]);
  let started = false;
  try {
    run('initdb', ['-D', dir, '-A', 'trust', '-U', 'postgres', '--no-locale']);
    run('pg_ctl', ['-D', dir, '-l', join(dir, 'log'), '-o', `-p ${port} -h 127.0.0.1 -k ${dir}`, '-w', 'start']);
    started = true;
    sql(`
      create role anon nologin; create role authenticated nologin;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
      create table public.tiers (user_id uuid, tier text);
      create function public.get_user_tier(p uuid) returns text language sql stable
        as $$ select coalesce((select tier from public.tiers where user_id = p), 'free') $$;
      create table public.suite_entitlements (email text, plan text, status text);
      create table public.organizations (id int primary key, seat_limit integer not null default 3,
        storage_limit_bytes bigint not null default 1099511627776);
      insert into public.organizations values (1, 3), (2, 7), (3, 3, 5);
      create schema walkthru;
      create table walkthru.billing_plan_requirements (plan text, display_name text, monthly_price_cents int,
        cloud_transcription_minutes int, max_transcription_minutes int, dynamic_ai_usage_billing boolean,
        dynamic_ai_usage_unit text, dynamic_ai_usage_price_cents int, updated_at timestamptz);
      insert into walkthru.billing_plan_requirements values
        ('free', 'Free', 0, 60, 30, false, null, null), ('pro_50', 'Pro 50', 999, 3000, 120, false, null, null),
        ('enterprise', 'Enterprise', 2000, null, null, true, 'ai_cost_cent', 1);
      insert into auth.users values
        ('00000000-0000-4000-8000-000000000001', 'Suite@x.com', now()), ('00000000-0000-4000-8000-000000000002', 'pro@x.com', now()),
        ('00000000-0000-4000-8000-000000000003', 'ended@x.com', now()), ('00000000-0000-4000-8000-000000000004', 'new@x.com', null),
        ('00000000-0000-4000-8000-000000000005', 'seat@x.com', now());
      insert into public.tiers select id, case when email = 'seat@x.com' then 'enterprise' else 'pro' end from auth.users;
      insert into public.suite_entitlements values ('suite@x.com', 'suite', 'trialing'), ('pro@x.com', 'survey', 'active'),
        ('ended@x.com', 'suite', 'canceled'), ('new@x.com', 'suite', 'active');
    `.replace("(1, 3), (2, 7), (3, 3, 5)", "(1, 3, default), (2, 7, default), (3, 3, 5)"));
    // Twice, as a deploy that is run again would.
    for (let i = 0; i < 2; i += 1) sql(readFileSync(MIGRATION, 'utf8'));

    const limit = (n) => Number(sql(`select public.get_storage_limit('00000000-0000-4000-8000-00000000000${n}')`));
    assert.equal(limit(1), 100 * GB, 'the Suite');
    assert.equal(limit(2), 10 * GB, 'Survey Pro on its own');
    assert.equal(limit(3), 10 * GB, 'a Suite that ended brings nothing');
    assert.equal(limit(4), 10 * GB, 'an email nobody confirmed brings nothing');
    assert.equal(limit(5), 100 * GB, 'an Enterprise seat');
    assert.equal(limit(9), 100 * 1024 ** 2, 'no plan');

    const pool = (id) => Number(sql(`select storage_limit_bytes from public.organizations where id = ${id}`));
    assert.deepEqual([pool(1), pool(2), pool(3)], [300 * GB, 700 * GB, 5], 'only the old 1 TB default changed');
    sql('update public.organizations set seat_limit = 12 where id = 1');
    assert.equal(pool(1), 1200 * GB, 'more seats, more storage');
    sql('update public.organizations set seat_limit = 0 where id = 1');
    assert.equal(pool(1), 300 * GB, 'never under 3 seats of it');
    sql('update public.organizations set seat_limit = 4, storage_limit_bytes = 99 where id = 1');
    assert.equal(pool(1), 99, 'a limit set by hand stays');
    sql('insert into public.organizations (id) values (4)');
    assert.equal(pool(4), 300 * GB, 'a new company');

    assert.equal(sql('select string_agg(plan || monthly_price_cents || $$/$$ || cloud_transcription_minutes, $$ $$ order by plan) from walkthru.billing_plan_requirements'),
      'enterprise3000/1200 free0/60 pro_501200/1200');
  } finally {
    if (started) try { run('pg_ctl', ['-D', dir, '-m', 'immediate', 'stop']); } catch { /* temporary */ }
    rmSync(dir, { recursive: true, force: true });
  }
});
