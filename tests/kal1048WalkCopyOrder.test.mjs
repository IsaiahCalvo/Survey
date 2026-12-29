// Walkthru migration of KAL-1048 (Dec 29), in a disposable local Postgres: it
// skips cleanly without schema walkthru, can run twice, gives marks saved in
// one go their own times in the order they were sent, and leaves a function it
// does not know as it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const migration = readFileSync(resolve(import.meta.dirname, '../supabase/migrations/20261229180000_walkthru_kal_1048_copy_order.sql'), 'utf8');
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

// The part of the live function that saves a new mark, word for word.
const TABLES = `
  create schema walkthru; create schema walkthru_private;
  create table walkthru.annotations (id uuid primary key, stroke jsonb, client_id uuid, version int,
    created_at timestamptz, updated_at timestamptz, deleted_at timestamptz);
  create function walkthru_private.mutate_saved_annotations_internal(a uuid, b uuid, p_operations jsonb) returns void language plpgsql as $f$
  declare v_metadata jsonb := '[]'; v_operation jsonb; v_now timestamptz := statement_timestamp();
  begin
    for v_operation in select value from jsonb_array_elements(p_operations) with ordinality o(value, n) order by n loop
        insert into walkthru.annotations(
          stroke, id, version, created_at, updated_at
        ) values (
          v_operation -> 'stroke',
          (v_operation ->> 'annotationId')::uuid,
          1,
          v_now,
          v_now
        );
      v_metadata := v_metadata || jsonb_build_array(jsonb_build_object('id', v_operation ->> 'annotationId'));
    end loop;
  end $f$;
  create function walkthru_private.duplicate_walkthrough_internal(a uuid, b jsonb) returns int language sql as 'select 7';`;

test('marks saved in one go keep the order they were sent in', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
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

  sql(TABLES);
  // A Duplicate it does not know is told of and left alone.
  assert.match(sql(migration).notes, /unexpected walkthru_private\.duplicate_walkthrough_internal/);
  assert.equal(sql('select walkthru_private.duplicate_walkthrough_internal(null, null)').out, '7');
  sql(migration);

  const ids = ['c', 'a', 'd', 'b'].map((letter) => `${letter.repeat(8)}-1111-4111-8111-111111111111`);
  const operations = JSON.stringify(ids.map((annotationId) => ({ annotationId, stroke: {} })));
  sql(`select walkthru_private.mutate_saved_annotations_internal(null, null, '${operations}')`);
  assert.deepEqual(sql('select id from walkthru.annotations order by created_at, id').out.split('\n'), ids);
  assert.equal(sql('select count(distinct updated_at) from walkthru.annotations').out, '1');
});
