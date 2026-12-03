import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const enabled = process.env.SURVEY_POSTGRES_INTEGRATION === '1';
const migration = (name) => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');

test('#2050: PostgreSQL enforces the reservation, quota, and cleanup order', { skip: !enabled }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-plot-quota-'));
  const cluster = join(dir, 'db');
  const job = '20000000-0000-4000-8000-000000000001';
  const run = (cmd, args, input) => execFileSync(cmd, args, {
    encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, input,
  }).trim();
  const sql = (query) => run('psql', ['-h', dir, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], query);
  const reserve = (key, bytes, writes = 0) => sql(`set role service_role; select plot_r2_reserve('${key}', '${job}', ${bytes}, ${writes}, 0);`);
  const commit = (key, bytes) => sql(`set role service_role; select plot_r2_commit('${job}', '${key}', ${bytes});`);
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
      create function public.user_can_access_project(uuid, text) returns boolean language sql as $$ select false $$;
      create table plot.jobs (
        id uuid primary key, project_id uuid, name text, file_name text, sheets integer, devices integer,
        revision text, saved_at timestamptz, file_key text, created_by uuid, updated_by uuid,
        created_at timestamptz, updated_at timestamptz, removed_at timestamptz
      );
      insert into plot.jobs (id) values ('${job}');
      ${migration('20261203070000_plot_kal_581_files')}
      ${migration('20261204000000_plot_r2_exact_upload_bytes')}
    `);

    assert.equal(reserve('old', 10, 1), 't');
    assert.equal(reserve('old', 50000, 1), 'f', 'a second link cannot grow the same reservation');
    assert.equal(reserve('old', 50000), 'f');
    assert.equal(reserve('old', 9), 'f');
    assert.equal(reserve('unknown', 10), 'f');
    assert.equal(reserve('above-cap', 209715201, 1), 'f');
    assert.throws(() => commit('old', 50000), /stored size does not match/);
    assert.equal(commit('old', 10), '');

    assert.equal(reserve('current', 20, 1), 't');
    assert.equal(commit('current', 20), '', 'a still-live upload keeps its quota');
    assert.equal(sql('select sum(bytes) from plot.r2_objects;'), '30');
    sql("update plot.r2_objects set upload_expires_at = now() - interval '1 minute' where key = 'old';");
    assert.equal(sql(`set role service_role; select plot_r2_retire_expired('${job}');`), 'old');
    assert.equal(reserve('old', 10, 1), 'f');
    assert.equal(sql('select sum(bytes) from plot.r2_objects;'), '30', 'retired storage counts until delete succeeds');
    sql(`set role service_role; select plot_r2_release('${job}', 'old');`);
    assert.equal(sql('select sum(bytes) from plot.r2_objects;'), '20');
    assert.equal(sql('select file_key from plot.jobs;'), 'current');

    for (let i = 0; i < 7; i += 1) assert.equal(reserve(`remaining-${i}`, 209715200, 1), 't');
    assert.equal(reserve('share-full', 209715200, 1), 'f');
    assert.throws(() => sql(`set role authenticated; select plot_r2_release('${job}', 'current');`), /permission denied/);
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
