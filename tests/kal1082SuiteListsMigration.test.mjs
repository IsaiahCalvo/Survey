// KAL-1082: the other apps' files of many Projects in one answer, in a
// disposable local Postgres: only Projects the caller can open, only what is
// ready and not in an Archive, and nothing without Walkthru's tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const migration = readFileSync(resolve(import.meta.dirname, '../supabase/migrations/20261231040000_kal_1082_files_of_many_projects.sql'), 'utf8');
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);
const id = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const [ANN, MINE, ALSO, THEIRS] = [1, 2, 3, 4].map(id);
const BASE = `
  create role anon; create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('my.id', true), '')::uuid $f$;
  grant usage on schema auth, public to anon, authenticated;
  create table public.members (project_id uuid, user_id uuid);
  insert into public.members values ('${MINE}', '${ANN}'), ('${ALSO}', '${ANN}');
  create function public.user_can_access_project(p uuid, role text) returns boolean language sql stable as
    $f$ select exists (select 1 from public.members m where m.project_id = p and m.user_id = auth.uid()) and role = 'viewer' $f$;
  create table public.suite_transfers (id uuid, project_id uuid, source_app text, target_app text, title text,
    metadata jsonb default '{}', status text default 'ready', r2_key text default 'secret', created_at timestamptz default now(), expires_at timestamptz default now() + interval '1 day');
  insert into public.suite_transfers (id, project_id, source_app, target_app, title, status, created_at, expires_at) values
    ('${id(5)}', '${MINE}', 'plot', 'survey', 'old', 'ready', now() - interval '2 hours', now() + interval '1 day'),
    ('${id(6)}', '${ALSO}', 'survey', 'plot', 'new', 'ready', now(), now() + interval '1 day'),
    ('${id(7)}', '${MINE}', 'plot', 'survey', 'pending', 'pending', now(), now() + interval '1 day'),
    ('${id(8)}', '${MINE}', 'plot', 'survey', 'over', 'ready', now(), now() - interval '1 hour'),
    ('${id(9)}', '${THEIRS}', 'plot', 'survey', 'theirs', 'ready', now(), now() + interval '1 day'),
    ('${id('a')}', null, 'plot', 'survey', 'loose', 'ready', now(), now() + interval '1 day');`;
const WALKS = `
  create schema walkthru;
  create table walkthru.walkthroughs (id uuid, name varchar(200), deleted_at timestamptz, archived_at timestamptz);
  create table public.project_walkthroughs (project_id uuid, walkthrough_id uuid);
  insert into walkthru.walkthroughs values ('${id(5)}', 'B walk', null, null), ('${id(6)}', 'A walk', null, null), ('${id(7)}', 'gone', now(), null), ('${id(8)}', 'put away', null, now()), ('${id(9)}', 'theirs', null, null);
  insert into public.project_walkthroughs values ('${MINE}', '${id(5)}'), ('${ALSO}', '${id(6)}'), ('${MINE}', '${id(7)}'), ('${MINE}', '${id(8)}'), ('${THEIRS}', '${id(9)}');`;

test('one answer for many Projects, and only the caller’s own', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-kal1082-'));
  const [data, socket, port] = [join(temp, 'data'), join(temp, 's'), 59000 + Math.floor(Math.random() * 3000)];
  mkdirSync(socket);
  const made = spawnSync('initdb', ['-D', data, '-U', 'postgres', '--auth=trust', '--no-locale', '-E', 'UTF8'], { encoding: 'utf8', env });
  if (made.status !== 0) {
    rmSync(temp, { recursive: true, force: true });
    t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
    return;
  }
  chmodSync(temp, 0o755);
  const started = spawnSync('pg_ctl', ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'], { encoding: 'utf8', timeout: 15000, env });
  t.after(() => {
    spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { env });
    rmSync(temp, { recursive: true, force: true });
  });
  assert.equal(started.status, 0, started.stderr);
  const psql = (input) => spawnSync('psql', ['-h', socket, '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], { encoding: 'utf8', env, input });
  const sql = (input) => { const done = psql(input); assert.equal(done.status, 0, done.stderr); return done.stdout.trim(); };
  const all = `array['${MINE}','${ALSO}','${THEIRS}','${MINE}']::uuid[]`;
  const as = (who, query) => `set role authenticated; set my.id = '${who}'; ${query}`;

  sql(BASE);
  sql(migration);
  sql(migration);
  assert.equal(sql(as(ANN, `select title from public.suite_list_transfers(${all})`)), 'new\nold');
  assert.equal(sql(as('', `select count(*) from public.suite_list_transfers(${all})`)), '0');
  assert.equal(sql(as(ANN, `select count(*) from public.suite_list_walks(${all})`)), '0', 'no Walkthru here');
  sql(WALKS);
  assert.equal(sql(as(ANN, `select name || ' ' || project_id from public.suite_list_walks(${all})`)), `A walk ${ALSO}\nB walk ${MINE}`);
  assert.equal(sql(as('', `select count(*) from public.suite_list_walks(${all})`)), '0');
  for (const name of ['suite_list_transfers', 'suite_list_walks']) {
    assert.match(psql(`set role anon; select * from public.${name}(${all})`).stderr, /permission denied/);
  }
});
