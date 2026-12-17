// KAL-907: Delete account removes the person's Plot job files from R2 (bucket
// plot-files) and their plot.r2_objects rows, not only the job rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plotFileKeys, removePlotFiles } from '../supabase/functions/_shared/plotAccountDeletion.js';
import { plotR2Env } from '../supabase/functions/_shared/plotJobFile.js';
import { r2ConfigFromEnv } from '../supabase/functions/_shared/r2.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const MIGRATION = 'supabase/migrations/20261217130000_account_deletion_plot_files.sql';
const CONFIG = { endpoint: 'https://r2.test', bucket: 'plot-files' };
const row = (job, key) => ({ job_id: job, key });

test('every Plot file is removed from R2, then dropped from the ledger', async () => {
  const removed = [];
  const forgotten = [];
  const logs = [];
  const summary = await removePlotFiles({
    rows: [row('a', 'jobs/a/r1.plt'), row('a', 'jobs/a/r2.plt'), row('b', 'jobs/b/r1.plt'), row('a', 'jobs/a/r2.plt')],
    config: CONFIG,
    remove: async (config, key) => { assert.equal(config, CONFIG); removed.push(key); },
    forget: async (keys) => { forgotten.push(keys); },
    log: (event, fields) => logs.push([event, fields]),
  });
  assert.deepEqual(removed, ['jobs/a/r1.plt', 'jobs/a/r2.plt', 'jobs/b/r1.plt']);
  assert.deepEqual(forgotten, [['jobs/a/r1.plt', 'jobs/a/r2.plt', 'jobs/b/r1.plt']]);
  assert.deepEqual(summary, { found: 3, removed: 3, failed: 0 });
  // Counts only, never a key.
  assert.deepEqual(logs, [['plot_files', { found: 3, removed: 3, failed: 0 }]]);
});

test('the ledger is updated 100 keys at a time', async () => {
  const rows = Array.from({ length: 250 }, (_, i) => row('a', `jobs/a/${i}.plt`));
  const batches = [];
  await removePlotFiles({ rows, config: CONFIG, remove: async () => {}, forget: async (keys) => { batches.push(keys.length); } });
  assert.deepEqual(batches, [100, 100, 50]);
});

test('no Plot files: nothing is called, even with R2 off', async () => {
  const summary = await removePlotFiles({
    rows: [],
    config: null,
    remove: async () => { throw new Error('not expected'); },
    forget: async () => { throw new Error('not expected'); },
  });
  assert.deepEqual(summary, { found: 0, removed: 0, failed: 0 });
});

test('a file R2 refuses fails the stage, after the others are removed and forgotten', async () => {
  const forgotten = [];
  await assert.rejects(removePlotFiles({
    rows: [row('a', 'jobs/a/1.plt'), row('a', 'jobs/a/2.plt'), row('a', 'jobs/a/3.plt')],
    config: CONFIG,
    remove: async (_config, key) => { if (key.endsWith('2.plt')) throw new Error('R2 DELETE 500'); },
    forget: async (keys) => { forgotten.push(...keys); },
  }), /Could not remove 1 Plot file$/);
  // A retry finds only the one that is left.
  assert.deepEqual(forgotten, ['jobs/a/1.plt', 'jobs/a/3.plt']);
});

test('Plot files with R2 off fail instead of being dropped from the ledger', async () => {
  await assert.rejects(removePlotFiles({
    rows: [row('a', 'jobs/a/1.plt')],
    config: null,
    remove: async () => { throw new Error('not expected'); },
    forget: async () => { throw new Error('not expected'); },
  }), /not configured/);
});

test('a ledger failure fails the stage', async () => {
  await assert.rejects(removePlotFiles({
    rows: [row('a', 'jobs/a/1.plt')],
    config: CONFIG,
    remove: async () => {},
    forget: async () => { throw new Error('Could not update Plot\'s file list: boom'); },
  }), /file list: boom/);
});

test('keys are distinct, in order, and blank ones are skipped', () => {
  assert.deepEqual(plotFileKeys([row('a', 'x'), row('a', ''), { job_id: 'a' }, null, row('b', 'y'), row('a', 'x')]), ['x', 'y']);
  assert.deepEqual(plotFileKeys(undefined), []);
});

test('delete-account uses the same bucket settings as plot-job-file', () => {
  const env = { R2_ENDPOINT: 'https://acct.r2.test', R2_BUCKET: 'survey-pdfs', R2_ACCESS_KEY_ID: 'id', R2_SECRET_ACCESS_KEY: 'secret' };
  const config = r2ConfigFromEnv(plotR2Env((name) => env[name]));
  assert.equal(config.bucket, 'plot-files');
  assert.equal(r2ConfigFromEnv(plotR2Env(() => undefined)), null);
  for (const path of ['supabase/functions/delete-account/index.ts', 'supabase/functions/plot-job-file/index.ts']) {
    assert.match(read(path), /r2ConfigFromEnv\(plotR2Env\(\(name: string\) => Deno\.env\.get\(name\)\)\)/, path);
  }
});

test('delete-account removes Plot files in the storage stage, before the projects go', () => {
  const source = read('supabase/functions/delete-account/index.ts');
  assert.match(source, /readAllRows<PlotFile>\(admin, 'account_deletion_plot_files', userId\)/);
  assert.match(source, /admin\.rpc\('account_deletion_forget_plot_files', \{ target_user_id: userId, p_keys: keys \}\)/);
  // Checked before billing is touched: no half-deleted account when R2 is off.
  assert.match(source, /if \(!plotConfig && \(await listPlotFiles\(admin, user\.id\)\)\.length\) \{\s*return json\(503,[\s\S]*await runAccountDeletionStages\(\{\s*\/\/[^\n]*\n[^\n]*\n\s*cancelBilling:/);
  assert.match(source, /removeStorage: async \(\) => \{\s*await moveKeptSidecars\(admin, sidecarMoves\);\s*await removeOwnedStorage\(admin, storedObjects\);\s*await removeOwnedPlotFiles\(admin, user\.id, plotConfig\);\s*\},\s*deleteAuthUser:/);
  // The job rows (and their projects) go only after the files.
  assert.ok(source.indexOf('removeOwnedPlotFiles(admin, user.id, plotConfig)') < source.indexOf("admin.from('projects').delete()"));
});

test('migration: Plot file keys come only from the person\'s own Projects, for the service role only', () => {
  const sql = read(MIGRATION);
  const list = sql.match(/create or replace function public\.account_deletion_plot_files[\s\S]*?\n\$\$;/)[0];
  assert.match(list, /security definer/);
  assert.match(list, /set search_path = ''/);
  assert.match(list, /auth\.role\(\) is distinct from 'service_role'[\s\S]*raise exception 'service role required'/);
  assert.match(list, /to_regclass\('plot\.r2_objects'\) is null/);
  assert.match(list, /from plot\.r2_objects o\s+join plot\.jobs j on j\.id = o\.job_id\s+join public\.projects p on p\.id = j\.project_id\s+where p\.user_id = target_user_id/);
  assert.match(list, /order by f\.job_id, f\.key/);

  const forget = sql.match(/create or replace function public\.account_deletion_forget_plot_files[\s\S]*?\n\$\$;/)[0];
  assert.match(forget, /auth\.role\(\) is distinct from 'service_role'[\s\S]*raise exception 'service role required'/);
  assert.match(forget, /pg_advisory_xact_lock\(hashtext\('public\.plot_r2_reserve'\)\)/);
  assert.match(forget, /delete from plot\.r2_objects o[\s\S]*p\.user_id = target_user_id;/);

  assert.match(sql, /revoke all on function public\.account_deletion_plot_files\(uuid\) from public, anon, authenticated;/);
  assert.match(sql, /grant execute on function public\.account_deletion_plot_files\(uuid\) to service_role;/);
  assert.match(sql, /revoke all on function public\.account_deletion_forget_plot_files\(uuid, text\[\]\) from public, anon, authenticated;/);
  assert.match(sql, /grant execute on function public\.account_deletion_forget_plot_files\(uuid, text\[\]\) to service_role;/);
  assert.doesNotMatch(sql, /\b(drop|truncate|alter table)\b/i);
});

test('Plot\'s per-person tables need no step: they cascade from the auth user', () => {
  const sql = read('supabase/migrations/20261217120000_plot_kal_907_job_labels_and_opens.sql');
  for (const table of ['job_labels', 'job_opens']) {
    const body = sql.match(new RegExp(`create table if not exists plot\\.${table} \\([\\s\\S]*?\\n\\);`))[0];
    assert.match(body, /user_id uuid not null default auth\.uid\(\) references auth\.users\(id\) on delete cascade/, table);
  }
  // Jobs go with the projects delete-account removes last.
  assert.match(read('supabase/migrations/20261123213000_plot_kal_580_jobs.sql'), /project_id uuid not null references public\.projects\(id\) on delete cascade/);
});

const enabled = process.env.SURVEY_POSTGRES_INTEGRATION === '1';

test('PostgreSQL: only the person\'s Projects\' Plot files are listed and forgotten', { skip: !enabled }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-plot-delete-'));
  const cluster = join(dir, 'db');
  const me = '10000000-0000-4000-8000-000000000001';
  const other = '10000000-0000-4000-8000-000000000002';
  const run = (cmd, args, input) => execFileSync(cmd, args, {
    encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, input,
  }).trim();
  const sql = (query) => run('psql', ['-h', dir, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], query);
  const asService = (query) => sql(`set role service_role; set test.role = 'service_role'; ${query}`);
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
      create schema plot;
      create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
      create function auth.role() returns text language sql as $$ select current_setting('test.role', true) $$;
      create function public.user_can_access_project(uuid, text) returns boolean language sql as $$ select false $$;
      create table public.projects (id uuid primary key, user_id uuid);
      create table plot.jobs (
        id uuid primary key, project_id uuid references public.projects(id) on delete cascade, name text, file_name text,
        sheets integer, devices integer, revision text, saved_at timestamptz, file_key text, created_by uuid,
        updated_by uuid, created_at timestamptz, updated_at timestamptz, removed_at timestamptz
      );
      ${read('supabase/migrations/20261203070000_plot_kal_581_files.sql')}
      ${read('supabase/migrations/20261204000000_plot_r2_exact_upload_bytes.sql')}
      ${read(MIGRATION)}
      insert into public.projects values ('20000000-0000-4000-8000-000000000001', '${me}'), ('20000000-0000-4000-8000-000000000002', '${other}');
      insert into plot.jobs (id, project_id, file_key, removed_at) values
        ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'jobs/mine/2.plt', null),
        ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'jobs/removed/1.plt', now()),
        ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', 'jobs/theirs/1.plt', null);
      insert into plot.r2_objects (key, job_id, bytes, committed) values
        ('jobs/mine/1.plt', '30000000-0000-4000-8000-000000000001', 0, true),
        ('jobs/mine/2.plt', '30000000-0000-4000-8000-000000000001', 20, true),
        ('jobs/theirs/1.plt', '30000000-0000-4000-8000-000000000003', 30, true);
    `);

    // Removed jobs and a file whose ledger row is missing are named too.
    assert.equal(asService(`select key from account_deletion_plot_files('${me}');`), 'jobs/mine/1.plt\njobs/mine/2.plt\njobs/removed/1.plt');
    assert.equal(asService(`select key from account_deletion_plot_files('${other}');`), 'jobs/theirs/1.plt');

    // Someone else's key sent along is not touched.
    assert.equal(asService(`select account_deletion_forget_plot_files('${me}', array['jobs/mine/1.plt', 'jobs/mine/2.plt', 'jobs/theirs/1.plt']);`), '2');
    assert.equal(sql('select key from plot.r2_objects order by key;'), 'jobs/theirs/1.plt');
    assert.equal(asService(`select account_deletion_forget_plot_files('${me}', array[]::text[]);`), '0');

    for (const call of [`account_deletion_plot_files('${me}')`, `account_deletion_forget_plot_files('${me}', array['x'])`]) {
      assert.throws(() => sql(`set role authenticated; select ${call};`), /permission denied/);
      // Granted to the role, but the role claim must be the service role too.
      assert.throws(() => sql(`set role service_role; set test.role = 'authenticated'; select ${call};`), /service role required/);
    }
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
