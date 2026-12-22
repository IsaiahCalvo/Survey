// KAL-978: a document in Survey's Archive (user_archived_at) must not show in
// the project file list Walkthru and Plot read. The migration runs against a
// throwaway local Postgres; the text check runs everywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migration = join(root, 'supabase/migrations/20261222150000_suite_assets_skip_user_archive.sql');
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin]).status === 0);
const env = { ...process.env, LC_ALL: 'C', LANG: 'C' };
const PROJECT = '11111111-1111-1111-1111-111111111111';

test('the project file list leaves out both kinds of archived document', () => {
  const sql = readFileSync(migration, 'utf8');
  assert.match(sql, /create or replace function public\.suite_list_project_assets/);
  assert.match(sql, /d\.archived is not true and d\.user_archived_at is null/);
  assert.match(sql, /user_can_access_project\(p_project_id, 'viewer'\)/);
});

test('only open documents come back', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-assets-'));
  const data = join(temp, 'data');
  const socket = join(temp, 'socket');
  const port = 59000 + Math.floor(Math.random() * 3000);
  const psqlArgs = ['-h', socket, '-p', String(port), '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'];
  const run = (command, args) => {
    const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', env });
    if (result.status !== 0) throw new Error(`${command} failed\n${result.stdout}\n${result.stderr}`);
    return String(result.stdout || '').trim();
  };
  mkdirSync(socket);
  run('initdb', ['-D', data, '--auth=trust', '--no-locale', '-E', 'UTF8']);
  const started = spawnSync('pg_ctl', ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'], { encoding: 'utf8', timeout: 15000, env });
  t.after(() => {
    spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { env });
    rmSync(temp, { recursive: true, force: true });
  });
  if (started.status !== 0) {
    t.skip('local Postgres would not start here');
    return;
  }
  run('psql', [...psqlArgs, '-c', `
    create schema auth; create schema plot;
    create function auth.uid() returns uuid language sql as $$ select '${PROJECT}'::uuid $$;
    create function public.user_can_access_project(uuid, text) returns boolean language sql as $$ select true $$;
    create table public.documents (id uuid primary key default gen_random_uuid(), name text, project_id uuid, archived boolean, user_archived_at timestamptz);
    create table public.project_items (id uuid, project_id uuid, archived_at timestamptz, links jsonb);
    create table plot.jobs (id uuid, name text, sheets int, project_id uuid, removed_at timestamptz);
    insert into public.documents (name, project_id, archived, user_archived_at) values
      ('open.pdf', '${PROJECT}', false, null),
      ('never marked.pdf', '${PROJECT}', null, null),
      ('downgraded.pdf', '${PROJECT}', true, null),
      ('in archive.pdf', '${PROJECT}', false, now());`]);
  run('psql', [...psqlArgs, '-f', migration]);
  const answer = JSON.parse(run('psql', [...psqlArgs, '-c', `select public.suite_list_project_assets('${PROJECT}')`]));
  assert.deepEqual(answer.documents.map(({ name }) => name), ['never marked.pdf', 'open.pdf']);
});
