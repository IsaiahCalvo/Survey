// KAL-1055 (20261230160000): in a disposable local Postgres, one send into a Project at a time. A second one gets its
// turn when the first ends, or when nobody has renewed it for 150 seconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migration = readFileSync(join(root, 'supabase/migrations/20261230160000_kal_1055_one_send_at_a_time.sql'), 'utf8');
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

test('one transaction, only signed-in people may call it, nobody reads the table', () => {
  const code = migration.replace(/--[^\n]*/g, '');
  assert.match(code, /^\s*begin\s*;[\s\S]*commit\s*;\s*$/i);
  assert.match(code, /enable row level security/);
  assert.match(code, /revoke all on table public\.project_sends from public, anon, authenticated;/);
  assert.equal(code.match(/set search_path = ''/g).length, 2);
  assert.doesNotMatch(code, /\b(drop table|drop column|truncate)\b/i);
});

test('the turn: one at a time, renewed, given back, or over by itself; it can run twice', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-k1055-'));
  const data = join(temp, 'data');
  const socket = join(temp, 's');
  const port = 59000 + Math.floor(Math.random() * 3000);
  const asRoot = process.getuid?.() === 0;
  const pg = (bin, args) => (asRoot
    ? spawnSync('su', ['postgres', '-s', '/bin/sh', '-c', [bin, ...args.map((a) => `'${a}'`)].join(' ')], { encoding: 'utf8', env })
    : spawnSync(bin, args, { encoding: 'utf8', env }));
  const sql = (source) => {
    const result = spawnSync('psql', ['-h', socket, '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq', '-f', '-'], { encoding: 'utf8', env, input: source });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  chmodSync(temp, 0o777);
  assert.equal(spawnSync('mkdir', ['-m', '777', socket]).status, 0);
  t.after(() => {
    pg(join(pgBinDirs[0] || '', 'pg_ctl'), ['-D', data, '-m', 'immediate', 'stop']);
    rmSync(temp, { recursive: true, force: true });
  });
  const init = pg(join(pgBinDirs[0] || '', 'initdb'), ['-D', data, '-U', 'postgres', '-A', 'trust']);
  if (init.status !== 0) { t.skip(`initdb would not run here: ${String(init.stderr).slice(-200)}`); return; }
  const start = pg(join(pgBinDirs[0] || '', 'pg_ctl'), ['-D', data, '-w', '-l', join(temp, 'log'), '-o', `-k ${socket} -p ${port} -c listen_addresses=`, 'start']);
  if (start.status !== 0) { t.skip('local Postgres would not start here'); return; }

  const [P, Q, A, B] = ['1', '2', 'a', 'b'].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
  sql(`create role anon; create role authenticated;
    create table public.projects (id uuid primary key);
    insert into public.projects values ('${P}'), ('${Q}');
    create function public.user_can_access_project(proj_id uuid, required_role text) returns boolean language sql as $$ select proj_id = '${P}' and required_role = 'editor' $$;`);
  sql(migration);
  sql(migration);
  const as = (query) => sql(`set role authenticated; ${query}`);
  const take = (token, project = P) => as(`select public.take_project_send('${project}', '${token}')`);
  const end = (token) => as(`select public.end_project_send('${P}', '${token}')`);

  assert.equal(take(A), 't');
  assert.equal(take(B), 'f');
  assert.equal(take(A), 't'); // still at it
  end(B); // not theirs to end
  assert.equal(take(B), 'f');
  end(A);
  assert.equal(take(B), 't');
  sql("update public.project_sends set ends_at = now() - interval '1 second'"); // the window was closed
  assert.equal(take(A), 't');
  assert.equal(take(B), 'f');
  assert.throws(() => take(A, Q), /cannot add to this project/);
  assert.throws(() => as('select * from public.project_sends'), /permission denied/);
  assert.throws(() => sql(`set role anon; select public.take_project_send('${P}', '${A}')`), /permission denied/);
  sql(`delete from public.projects where id = '${P}'`);
  assert.equal(sql('select count(*) from public.project_sends'), '0');
});
