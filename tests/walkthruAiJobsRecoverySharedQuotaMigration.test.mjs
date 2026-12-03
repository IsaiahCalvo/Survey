// Walkthru #626/#628/#630 companion migration test (Walkthru PR 637):
// 1) Static checks on the migration text (walkthru schema guard, one
//    transaction, service_role-only grants, every function SECURITY DEFINER,
//    no public.*).
// 2) Disposable local Postgres: clean skip without schema walkthru; applied
//    twice over a minimal walkthru schema; duplicates soft-marked, never
//    deleted; a request that lost the claim can't clear the winner's hold; a
//    hold is never closed without its usage row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migrationName = '20261202223000_walkthru_ai_jobs_recovery_shared_quota.sql';
const sqlText = readFileSync(join(root, 'supabase/migrations', migrationName), 'utf8');

// Debian keeps the server tools off PATH; look there too.
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = {
  ...process.env,
  LC_ALL: 'C',
  LANG: 'C',
  PATH: [...pgBinDirs, process.env.PATH].join(':'),
};
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every(
  (bin) => spawnSync('which', [bin], { env }).status === 0,
);

const FUNCTIONS = [
  ['claim_ai_job', 'text, uuid, integer'],
  ['renew_ai_job_lease', 'uuid, uuid, text'],
  ['reserve_cloud_transcription_minutes', 'uuid, integer, integer, integer, uuid, integer'],
  ['attach_cloud_transcription_reservation_job', 'uuid, uuid, uuid'],
  ['settle_cloud_transcription_minutes', 'uuid, integer, uuid, uuid, uuid, text, text, text, text, text, jsonb'],
  ['release_cloud_transcription_minutes', 'uuid'],
];

test('Walkthru #626/#628/#630 companion migration text: schema guard, transaction, grants', () => {
  const migrations = readdirSync(join(root, 'supabase/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .sort();
  assert.equal(migrations.at(-1) >= migrationName, true);

  assert.match(sqlText, /to_regnamespace\('walkthru'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regclass\('walkthru\.ai_jobs'\)\s+is\s+null/i);
  assert.match(sqlText, /^\s*begin\s*;/im);
  assert.match(sqlText, /^\s*commit\s*;/im);
  // Every "never charge twice" path relies on this unique index.
  assert.match(
    sqlText,
    /create unique index if not exists billing_usage_events_owner_feature_ai_job_uidx\s+on walkthru\.billing_usage_events \(owner_id, feature, ai_job_id\)/i,
  );
  // A job that finished offline never posts cloud usage; holds pay only their own account.
  assert.match(sqlText, /j\.result ->> 'transcriptionProvider' = 'cloud'/);
  assert.match(sqlText, /j\.owner_id = v_owner_id/);
  assert.doesNotMatch(sqlText, /\bsecurity\s+invoker\b/i);
  for (const [name, args] of FUNCTIONS) {
    const escapedArgs = args.replace(/,\s*/g, ',\\s*');
    assert.match(
      sqlText,
      new RegExp(`grant\\s+execute\\s+on\\s+function\\s+walkthru\\.${name}\\s*\\(\\s*${escapedArgs}\\s*\\)\\s+to\\s+service_role\\s*;`, 'i'),
      name,
    );
    assert.match(
      sqlText,
      new RegExp(`revoke\\s+all\\s+on\\s+function\\s+walkthru\\.${name}\\s*\\([^)]*\\)\\s+from\\s+public,\\s*anon,\\s*authenticated\\s*;`, 'i'),
      name,
    );
  }
  assert.doesNotMatch(sqlText.replace(/--[^\n]*/g, ''), /\bpublic\./i);
  assert.doesNotMatch(sqlText.replace(/--[^\n]*/g, ''), /\bdelete\s+from\b/i);
});

test(
  'Walkthru #626/#628/#630 companion migration runs twice and keeps holds honest in local Postgres',
  { skip: !hasPostgres && 'no local Postgres' },
  async (t) => {
    const temp = mkdtempSync(join(tmpdir(), 'survey-wt637-'));
    const data = join(temp, 'data');
    const socket = join(temp, 's');
    const port = 59000 + Math.floor(Math.random() * 3000);
    const psqlArgs = ['-h', socket, '-p', String(port), '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'];
    const run = (command, args, input) => {
      const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', env, input });
      if (result.status !== 0) {
        throw new Error(`${command} failed (${result.status})\n${result.stdout}\n${result.stderr}`);
      }
      return String(result.stdout || '').trim();
    };
    const sql = (source) => run('psql', [...psqlArgs, '-f', '-'], source);

    run('mkdir', ['-p', socket]);
    const made = spawnSync('initdb', ['-D', data, '--auth=trust', '--no-locale', '-E', 'UTF8'], {
      encoding: 'utf8',
      env,
    });
    if (made.status !== 0) {
      // initdb refuses to run as root, as on some cloud machines.
      rmSync(temp, { recursive: true, force: true });
      t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
      return;
    }
    const started = spawnSync(
      'pg_ctl',
      ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'],
      { encoding: 'utf8', timeout: 15000, env },
    );
    if (started.status !== 0) {
      rmSync(temp, { recursive: true, force: true });
      t.skip('local Postgres would not start here');
      return;
    }
    t.after(() => {
      spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env });
      rmSync(temp, { recursive: true, force: true });
    });

    // Without schema walkthru the file skips and creates nothing.
    sql(sqlText);
    assert.equal(sql("select to_regnamespace('walkthru') is null;"), 't');

    const OWNER = '11111111-1111-4111-8111-111111111111';
    const WALK = '33333333-3333-4333-8333-333333333333';
    const REC = '44444444-4444-4444-8444-444444444444';
    const JOB_DONE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
    const JOB_DUP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
    const JOB = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';

    sql(BASE_SCHEMA);
    // A legacy duplicate pair for one take, plus usage on the loser.
    sql(`
      insert into walkthru.ai_jobs (id, owner_id, walkthrough_id, surface, status, idempotency_key,
        source_table, source_id, source_hash, target_kind, attempts, completed_at, created_at)
      values
        ('${JOB_DONE}', '${OWNER}', '${WALK}', 'transcription', 'succeeded', 'k1',
         'audio_recordings', '${REC}', 'h1', 'raw_and_cleaned', 1, now(), now() - interval '2 hours'),
        ('${JOB_DUP}', '${OWNER}', '${WALK}', 'transcription', 'queued', 'k2',
         'audio_recordings', '${REC}', 'h1', 'raw_and_cleaned', 0, null, now() - interval '1 hour');
      insert into walkthru.billing_usage_events (owner_id, feature, quantity, unit, ai_job_id)
      values ('${OWNER}', 'cloud_transcription', 3460, 'seconds', '${JOB_DUP}');
    `);

    sql(sqlText);
    sql(sqlText);

    assert.equal(
      sql(`select string_agg(status, ',' order by created_at) from walkthru.ai_jobs;`),
      'succeeded,superseded',
    );
    assert.equal(sql(`select count(*) from walkthru.billing_usage_events;`), '1');
    for (const [name] of FUNCTIONS) {
      assert.equal(
        sql(`select bool_and(p.prosecdef) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'walkthru' and p.proname = '${name}';`),
        't',
        name,
      );
    }

    // Two requests reserve for one job; only the claim winner links its hold.
    const reserve = (seconds) =>
      sql(`select reservation_id from walkthru.reserve_cloud_transcription_minutes(
             '${OWNER}', ${seconds}, 3600, null, null, 900) where ok;`);
    const holdA = reserve(60);
    const holdB = reserve(60);
    assert.ok(holdA && holdB);
    sql(`insert into walkthru.ai_jobs (id, owner_id, walkthrough_id, surface, status, idempotency_key,
           source_table, source_id, source_hash, target_kind)
         values ('${JOB}', '${OWNER}', '${WALK}', 'transcription', 'queued', 'k3',
           'audio_recordings', '${REC}', 'h2', 'raw_and_cleaned');`);
    const attempt = sql(`select attempt->>'id' from walkthru.claim_ai_job('winner', '${JOB}', 300);`);
    assert.equal(
      sql(`select walkthru.attach_cloud_transcription_reservation_job('${holdA}', '${JOB}', '${attempt}');`),
      't',
    );
    assert.equal(
      sql(`select walkthru.attach_cloud_transcription_reservation_job('${holdB}', '${JOB}', gen_random_uuid());`),
      'f',
    );
    sql(`select walkthru.release_cloud_transcription_minutes('${holdB}');`);
    assert.equal(
      sql(`select status from walkthru.cloud_transcription_minute_reservations where id = '${holdA}';`),
      'reserved',
    );
    // 3,460 posted + 60 held: 90 more does not fit.
    assert.equal(reserve(90), '');

    // A settle with no usage row is refused; the hold stays counted.
    assert.equal(
      sql(`select ok from walkthru.settle_cloud_transcription_minutes('${holdA}', 60, '${JOB}');`),
      'f',
    );
    assert.equal(
      sql(`select ok from walkthru.settle_cloud_transcription_minutes('${holdA}', 60, '${JOB}', null,
             '${REC}', 'audio_recordings', 'deepgram', 'nova-3', 'cloud', null, '{}'::jsonb);`),
      't',
    );
    assert.equal(
      sql(`select count(*) from walkthru.billing_usage_events where ai_job_id = '${JOB}';`),
      '1',
    );
  },
);

const BASE_SCHEMA = `

create role anon nologin;
create role authenticated nologin;
create role service_role nologin;

create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');

create schema walkthru;
grant usage on schema walkthru to anon, authenticated, service_role;

create table walkthru.organizations (id uuid primary key);
create table walkthru.walkthroughs (id uuid primary key);
insert into walkthru.walkthroughs(id) values ('33333333-3333-4333-8333-333333333333');

create table walkthru.ai_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid references walkthru.organizations(id) on delete set null,
  walkthrough_id uuid not null references walkthru.walkthroughs(id) on delete cascade,
  parent_job_id uuid references walkthru.ai_jobs(id) on delete set null,
  supersedes_job_id uuid references walkthru.ai_jobs(id) on delete set null,
  superseded_by_job_id uuid references walkthru.ai_jobs(id) on delete set null,
  surface text not null,
  status text not null default 'queued',
  idempotency_key text not null,
  source_table text not null,
  source_id uuid not null,
  source_hash text,
  source_revision text,
  source_updated_at timestamptz,
  target_table text,
  target_id uuid,
  target_kind text,
  provider_name text,
  provider_model text,
  provider_profile text,
  provider_request_id text,
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  started_at timestamptz,
  completed_at timestamptz,
  canceled_at timestamptz,
  error_code text,
  error_message text,
  metadata jsonb not null default '{}'::jsonb,
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_jobs_surface_check
    check (surface in ('transcription', 'meeting_notes', 'tts')),
  constraint ai_jobs_status_check
    check (status in ('queued', 'running', 'retrying', 'succeeded', 'failed', 'canceled', 'superseded')),
  constraint ai_jobs_attempts_check check (attempts >= 0),
  constraint ai_jobs_max_attempts_check check (max_attempts >= 1),
  constraint ai_jobs_error_pair_check
    check (
      (error_code is null and error_message is null)
      or (error_code is not null and error_message is not null)
    ),
  constraint ai_jobs_completion_status_check
    check (
      (completed_at is null and status not in ('succeeded', 'failed', 'canceled', 'superseded'))
      or (completed_at is not null and status in ('succeeded', 'failed', 'canceled', 'superseded'))
    )
);

create unique index ai_jobs_owner_surface_idempotency_active_idx
  on walkthru.ai_jobs (owner_id, surface, idempotency_key)
  where status in ('queued', 'running', 'retrying', 'succeeded');

create table walkthru.ai_job_attempts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references walkthru.ai_jobs(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid references walkthru.organizations(id) on delete set null,
  walkthrough_id uuid not null references walkthru.walkthroughs(id) on delete cascade,
  surface text not null,
  attempt_number integer not null,
  worker_id text,
  provider_name text,
  provider_model text,
  provider_request_id text,
  status text not null default 'running',
  error_code text,
  error_message text,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_job_attempts_surface_check
    check (surface in ('transcription', 'meeting_notes', 'tts')),
  constraint ai_job_attempts_number_check check (attempt_number > 0),
  constraint ai_job_attempts_status_check
    check (status in ('running', 'succeeded', 'failed')),
  constraint ai_job_attempts_error_pair_check
    check (
      (error_code is null and error_message is null)
      or (error_code is not null and error_message is not null)
    ),
  constraint ai_job_attempts_completion_check
    check (
      (completed_at is null and status = 'running')
      or (completed_at is not null and status in ('succeeded', 'failed'))
    ),
  constraint ai_job_attempts_job_number_unique unique (job_id, attempt_number)
);

create table walkthru.billing_usage_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid references walkthru.organizations(id) on delete set null,
  feature text not null,
  quantity integer not null check (quantity >= 0),
  unit text not null,
  source_id uuid,
  source_table text,
  ai_job_id uuid references walkthru.ai_jobs(id) on delete set null,
  provider_name text,
  provider_model text,
  provider_profile text,
  provider_request_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create unique index billing_usage_events_owner_feature_ai_job_uidx
  on walkthru.billing_usage_events(owner_id, feature, ai_job_id)
  where ai_job_id is not null;

create unique index billing_usage_events_owner_feature_provider_request_uidx
  on walkthru.billing_usage_events(
    owner_id,
    feature,
    coalesce(provider_name, ''),
    provider_request_id
  )
  where provider_request_id is not null;

create table walkthru.transcripts (
  id uuid primary key default gen_random_uuid(),
  walkthrough_id uuid not null references walkthru.walkthroughs(id) on delete cascade,
  generation_job_id uuid references walkthru.ai_jobs(id) on delete restrict
);

grant select, insert, update, delete on all tables in schema walkthru to service_role;
`;
