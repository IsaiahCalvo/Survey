// KAL-907: account_export_plot_rows on a real PostgreSQL, with Plot's own
// migrations: only the service role may call it, and it returns the jobs in
// the person's own Projects and only their own labels and opens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const enabled = process.env.SURVEY_POSTGRES_INTEGRATION === '1';
const migration = (name) => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');

const ME = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const MINE = '00000000-0000-4000-8000-0000000000a1';
const CO_OWNED = '00000000-0000-4000-8000-0000000000a2';
const VIEWED = '00000000-0000-4000-8000-0000000000a3';
const job = (n) => `00000000-0000-4000-8000-0000000000b${n}`;

test('KAL-907: PostgreSQL returns only the person\'s Plot rows, to the service role only', { skip: !enabled }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-plot-export-'));
  const cluster = join(dir, 'db');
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
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function auth.role() returns text language sql as $$ select coalesce(nullif(current_setting('test.role', true), ''), 'anon') $$;
      create function auth.jwt() returns jsonb language sql as $$ select '{}'::jsonb $$;
      create table public.projects (
        id uuid primary key, user_id uuid, name text, updated_at timestamptz,
        user_archived_at timestamptz, archived boolean
      );
      create table public.project_collaborators (project_id uuid, user_id uuid, status text, role text);
      create function public.user_can_access_project(uuid, text) returns boolean language sql as $$ select true $$;
      insert into auth.users values ('${ME}'), ('${OTHER}');
      insert into public.projects (id, user_id, name) values
        ('${MINE}', '${ME}', 'Mine'), ('${CO_OWNED}', '${OTHER}', 'Co-owned'), ('${VIEWED}', '${OTHER}', 'Viewed');
      insert into public.project_collaborators values
        ('${CO_OWNED}', '${ME}', 'active', 'owner'), ('${VIEWED}', '${ME}', 'active', 'viewer');
      ${migration('20261123213000_plot_kal_580_jobs')}
      ${migration('20261203070000_plot_kal_581_files')}
      ${migration('20261204000000_plot_r2_exact_upload_bytes')}
      ${migration('20261217022639_plot_kal_907_job_labels_and_opens')}
      ${migration('20261217053711_account_export_plot_rows')}
      insert into plot.jobs (id, project_id, name, file_name, file_key) values
        ('${job(1)}', '${MINE}', 'Level 1', 'Level 1.plt', 'jobs/${job(1)}/r1.plt'),
        ('${job(2)}', '${CO_OWNED}', 'Annex', 'Annex.plt', null),
        ('${job(3)}', '${VIEWED}', 'Not mine', 'Not mine.plt', 'jobs/${job(3)}/r1.plt');
      insert into plot.job_labels (user_id, job_id, label) values
        ('${ME}', '${job(3)}', 'Watch'), ('${OTHER}', '${job(1)}', 'Theirs');
      insert into plot.job_opens (user_id, job_id, opened_at) values
        ('${ME}', '${job(9)}', '2026-12-01T00:00:00Z'), ('${OTHER}', '${job(1)}', '2026-12-02T00:00:00Z');
    `);

    const rows = (as) => sql(`set test.role = '${as}'; select table_name || ' ' || coalesce(row_data ->> 'name', '') || ' ' || coalesce(row_data ->> 'project_name', '') || ' ' || coalesce(row_data ->> 'label', '') || ' ' || coalesce(row_data ->> 'job_id', '') from public.account_export_plot_rows('${ME}');`)
      .split('\n').map((line) => line.trim());
    assert.deepEqual(rows('service_role'), [
      'jobs Level 1 Mine',
      'jobs Annex Co-owned',
      `job_labels   Watch ${job(3)}`,
      `job_opens    ${job(9)}`,
    ]);
    const fileKey = sql(`set test.role = 'service_role'; select row_data ->> 'file_key' from public.account_export_plot_rows('${ME}') where table_name = 'jobs' and row_data ->> 'id' = '${job(1)}';`);
    assert.equal(fileKey, `jobs/${job(1)}/r1.plt`);

    assert.throws(() => sql(`set test.role = 'authenticated'; select * from public.account_export_plot_rows('${ME}');`), /service role required/);
    assert.throws(() => sql(`set role authenticated; select * from public.account_export_plot_rows('${ME}');`), /permission denied/);
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
