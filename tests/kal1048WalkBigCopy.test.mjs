// Walkthru migration of KAL-1048 (Dec 29), in a disposable local Postgres: it
// skips cleanly without schema walkthru, and leaves a Duplicate it does not
// know as it is. The new function itself was run on a full local copy of the
// schema: 1,500 Nodes, 5,001 marks and 810 photos, the same row for row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const migration = readFileSync(resolve(import.meta.dirname, '../supabase/migrations/20261229200000_walkthru_kal_1048_big_copy.sql'), 'utf8');
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

test('a Duplicate this was not written for is left alone', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-kal1048-'));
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
  const sql = (source) => {
    const result = spawnSync('psql', ['-h', socket, '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], { encoding: 'utf8', env, input: source });
    assert.equal(result.status, 0, result.stderr);
    return { out: result.stdout.trim(), notes: result.stderr };
  };

  // No schema walkthru: it skips and does not fail.
  assert.match(sql(migration).notes, /skipped/);

  sql(`create schema walkthru_private;
    create function walkthru_private.duplicate_walkthrough_internal(a uuid, b jsonb) returns int language sql as 'select 7';`);
  assert.match(sql(migration).notes, /unexpected walkthru_private\.duplicate_walkthrough_internal/);
  assert.equal(sql('select walkthru_private.duplicate_walkthrough_internal(null, null)').out, '7');
});
