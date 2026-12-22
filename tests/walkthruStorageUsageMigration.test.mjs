// Walkthru storage usage migration (20261222080000): in a disposable local
// Postgres, the file skips cleanly without schema walkthru; over the old
// function it runs twice, adds up only the caller's own folder, never asks row
// security about other accounts' files, and is closed to signed-out callers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migration = readFileSync(
  join(root, 'supabase/migrations/20261222080000_walkthru_storage_usage_own_folder_only.sql'),
  'utf8',
);
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

test('walkthru storage usage adds up the caller\'s own folder only', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-wtusage-'));
  const data = join(temp, 'data');
  const socket = join(temp, 's');
  const port = 59000 + Math.floor(Math.random() * 3000);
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

  const psql = (source) => spawnSync('psql', ['-h', socket, '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], { encoding: 'utf8', env, input: source });
  const sql = (source) => {
    const result = psql(source);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const usageAs = (role, uid) => psql(
    `set test.uid = '${uid}'; set role ${role}; select walkthru.get_walkthrough_storage_usage_bytes();`,
  );

  // No schema walkthru: skips, does not fail.
  sql(migration);

  sql(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage; create schema walkthru;
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table storage.objects (bucket_id text, name text, metadata jsonb);
    insert into storage.objects values
      ('walkthrough-assets', '${ME}/walk/a.pdf', '{"size": 100}'),
      ('walkthrough-assets', '${ME}/walk/b.png', '{"size": "20"}'),
      ('walkthrough-assets', '${ME}/walk/no-size.png', '{}'),
      ('walkthrough-assets', '${ME}/walk/no-metadata.png', null),
      ('walkthrough-assets', '${ME}x/not-mine.pdf', '{"size": 7000}'),
      ('walkthrough-assets', '${OTHER}/walk/c.pdf', '{"size": 5000}'),
      ('documents', '${ME}/d.pdf', '{"size": 9000}');
    -- Row security that fails if it is ever asked: the old function's slow part.
    create function storage.slow_check() returns boolean language plpgsql
      as $$ begin raise exception 'row security was asked'; end $$;
    alter table storage.objects enable row level security;
    create policy slow on storage.objects for select to authenticated using (storage.slow_check());
    grant usage on schema auth, storage, walkthru to anon, authenticated;
    grant select on storage.objects to authenticated;
    create function walkthru.get_walkthrough_storage_usage_bytes() returns bigint language sql stable
      as $$ select coalesce(sum((o.metadata->>'size')::bigint), 0)::bigint from storage.objects o
            where o.bucket_id = 'walkthrough-assets' and split_part(o.name, '/', 1) = auth.uid()::text $$;
  `);
  assert.match(usageAs('authenticated', ME).stderr, /row security was asked/);

  sql(migration);
  sql(migration);

  assert.equal(usageAs('authenticated', ME).stdout.trim(), '120');
  assert.equal(usageAs('authenticated', OTHER).stdout.trim(), '5000');
  assert.equal(usageAs('authenticated', '').stdout.trim(), '0');
  assert.match(usageAs('anon', ME).stderr, /permission denied/);
});
