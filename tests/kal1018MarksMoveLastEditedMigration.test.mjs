// KAL-1018 (20261230120000): in a disposable local Postgres, a new History line
// moves its document's "Last edited", at most once a minute, and is kept even
// when the date can't move.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migration = readFileSync(join(root, 'supabase/migrations/20261230120000_kal_1018_marks_move_last_edited.sql'), 'utf8');
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

test('one transaction, one trigger, nobody can call the function, no row is touched', () => {
  const code = migration.replace(/--[^\n]*/g, '');
  assert.match(code, /^\s*begin\s*;[\s\S]*commit\s*;\s*$/i);
  assert.match(code, /revoke all on function public\.touch_document_last_edited\(\) from public, anon, authenticated;/);
  assert.match(code, /set search_path = ''/);
  assert.doesNotMatch(code, /\b(delete from|drop table|drop column|truncate)\b/i);
});

test('a History line moves Last edited once a minute, on its own document only; it can run twice', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-k1018-'));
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

  sql(`create role anon; create role authenticated;
    create table public.documents (id int primary key, name text, updated_at timestamptz);
    create table public.document_history_events (id serial primary key, document_id int, summary text);
    insert into public.documents values (1, 'a', '2026-01-02T03:04:05Z'), (2, 'b', '2026-01-02T03:04:05Z');`);
  sql(migration);
  sql(migration);
  const line = (id) => sql(`insert into public.document_history_events (document_id, summary) values (${id}, 'drew a pen stroke')`);
  const at = (id) => sql(`select updated_at from public.documents where id = ${id}`);

  const other = at(2);
  line(1);
  assert.equal(sql("select updated_at > now() - interval '10 seconds' from public.documents where id = 1"), 't');
  assert.equal(at(2), other, 'the other document keeps its own date');

  const first = at(1);
  line(1);
  assert.equal(at(1), first, 'a second line in the same minute writes nothing');
  sql("update public.documents set updated_at = now() - interval '2 minutes' where id = 1");
  line(1);
  assert.equal(sql("select updated_at > now() - interval '10 seconds' from public.documents where id = 1"), 't');

  // A document that refuses the change does not cost the History line.
  sql(`create function public.no() returns trigger language plpgsql as $$ begin raise exception 'no'; end $$;
    create trigger no before update on public.documents for each row execute function public.no();`);
  line(2);
  assert.equal(at(2), other);
  assert.equal(sql('select count(*) from public.document_history_events'), '4');
});
