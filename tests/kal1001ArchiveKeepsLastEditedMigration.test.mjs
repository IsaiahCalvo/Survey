// KAL-1001 (20261224120000): in a disposable local Postgres, archiving and
// restoring leave "Last edited" alone, and a real edit still moves it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migration = readFileSync(join(root, 'supabase/migrations/20261224120000_kal_1001_archive_keeps_last_edited.sql'), 'utf8');
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);
const TABLES = ['documents', 'projects', 'templates'];

test('one transaction, all three tables, nobody can call the function, no row is touched', () => {
  const code = migration.replace(/--[^\n]*/g, '');
  assert.match(code, /^\s*begin\s*;[\s\S]*commit\s*;\s*$/i);
  for (const table of TABLES) assert.ok(code.includes(`before update on public.${table}`), table);
  assert.match(code, /revoke all on function public\.keep_updated_at_on_archive\(\) from public, anon, authenticated;/);
  assert.match(code, /set search_path = ''/);
  assert.doesNotMatch(code, /\b(update public|delete from|drop table|drop column|truncate)\b/i);
});

test('archive and restore keep updated_at; an edit moves it; it can run twice', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-k1001-'));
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

  // The stamping function and triggers as the baseline makes them.
  sql(`create role anon; create role authenticated;
    create function public.update_updated_at_column() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
    ${TABLES.map((table) => `
      create table public.${table} (id int primary key, name text, user_archived_at timestamptz, user_archive_expires_at timestamptz, updated_at timestamptz);
      insert into public.${table} values (1, 'a', null, null, '2026-01-02T03:04:05Z');
      create trigger update_${table}_updated_at before update on public.${table} for each row execute function public.update_updated_at_column();`).join('')}`);
  sql(migration);
  sql(migration);

  for (const table of TABLES) {
    const kept = () => sql(`select updated_at = '2026-01-02T03:04:05Z' from public.${table}`);
    sql(`update public.${table} set user_archived_at = now(), user_archive_expires_at = now() + interval '30 days', updated_at = now()`);
    assert.equal(kept(), 't', `${table}: archive`);
    assert.equal(sql(`select user_archive_expires_at > now() + interval '29 days' from public.${table}`), 't', `${table}: the purge date is its own`);
    sql(`update public.${table} set user_archived_at = null, user_archive_expires_at = null`);
    assert.equal(kept(), 't', `${table}: restore`);
    sql(`update public.${table} set name = 'b'`);
    assert.equal(kept(), 'f', `${table}: a rename is an edit`);
  }
});
