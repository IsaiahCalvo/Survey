// KAL-1001 (20261224160000, 20261224160100): Category Types and a true "Last
// edited" for walkthroughs, in a disposable local Postgres.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const read = (name) => readFileSync(join(root, 'supabase/migrations', name), 'utf8');
const lock = read('20261224131000_walkthru_kal_1001_document_lock.sql');
const types = read('20261224160000_walkthru_kal_1001_category_types.sql');
const edited = read('20261224160100_walkthru_kal_1001_last_edited.sql');
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

test('neither file changes a row or drops anything but its own trigger', () => {
  for (const file of [types, edited]) {
    const code = file.replace(/--[^\n]*/g, '');
    assert.doesNotMatch(code, /\b(delete from|drop table|drop column|truncate)\b/i);
    assert.match(code, /'lock_timeout', '5s'/);
  }
});

test('Types keep a list, and a person\'s change inside a walkthrough moves its Last edited', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-k1001w-'));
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

  const TABLES = [...edited.match(/foreach content_table in array array\[([\s\S]*?)\] loop/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  assert.ok(TABLES.includes('nodes') && TABLES.includes('notes'));
  sql(`create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create schema walkthru; create schema walkthru_private;
    create table walkthru.walkthroughs (id uuid primary key, owner_id uuid, name text, archived_at timestamptz, updated_at timestamptz);
    insert into walkthru.walkthroughs values ('00000000-0000-4000-8000-000000000001', null, 'a', null, '2026-01-02T03:04:05Z');
    ${TABLES.map((table) => `create table walkthru.${table} (id int primary key, walkthrough_id uuid references walkthru.walkthroughs(id) on delete cascade, name text, updated_at timestamptz, deleted_at timestamptz);`).join('\n')}`);
  for (const file of [lock, types, edited, types, edited]) sql(file);

  const W = "'00000000-0000-4000-8000-000000000001'";
  const as = (role, source) => sql(`select set_config('request.jwt.claim.role', '${role}', false); ${source}`);
  const moved = () => {
    const now = sql('select updated_at > now() - interval \'1 minute\' from walkthru.walkthroughs');
    sql("set session_replication_role = replica; update walkthru.walkthroughs set updated_at = '2026-01-02T03:04:05Z'");
    return now === 't';
  };
  sql(`insert into walkthru.nodes values (9, ${W}, 'server')`);
  assert.equal(moved(), false, "the server's own work is not an edit");
  for (const table of TABLES) {
    as('authenticated', `insert into walkthru.${table} values (1, ${W}, 'a')`);
    assert.equal(moved(), true, `${table}: added`);
    as('authenticated', `update walkthru.${table} set updated_at = now() where id = 1`);
    assert.equal(moved(), false, `${table}: saved with nothing new`);
    as('authenticated', `update walkthru.${table} set name = 'b' where id = 1`);
    assert.equal(moved(), true, `${table}: changed`);
    as('authenticated', `delete from walkthru.${table} where id = 1`);
    assert.equal(moved(), true, `${table}: deleted`);
  }
  assert.equal(sql("insert into walkthru.node_types (id, walkthrough_id) values (5, null) returning category_types"), '[]');
  sql(`update walkthru.node_types set category_types = '[{"id":"1","name":"PTZ"}]' where id = 5`);
  assert.throws(() => sql(`update walkthru.node_types set category_types = '{}' where id = 5`), /node_types_category_types_list/);
  as('authenticated', `delete from walkthru.walkthroughs`);
  assert.equal(sql('select count(*) from walkthru.nodes'), '0', 'a walkthrough with work in it still deletes');
});
