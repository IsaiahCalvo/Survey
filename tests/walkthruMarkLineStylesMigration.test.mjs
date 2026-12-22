// Walkthru mark line styles migration (20261222080100): in a disposable local
// Postgres, the file skips cleanly without schema walkthru_private; over the
// old checks it runs twice, lets Long dash, Dash dot and the two reversed
// arrowheads through, keeps the ones that worked, and still refuses others.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migration = readFileSync(
  join(root, 'supabase/migrations/20261222080100_walkthru_mark_line_styles.sql'),
  'utf8',
);
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

// The live checks' own lists, with the rest of each check left out.
const OLD_CHECKS = `
  create schema walkthru_private;
  create function walkthru_private.annotation_stroke_point_count_base_20261017(p jsonb) returns boolean language sql immutable
    as $f$ select p->>'lineStyle' in ('solid', 'dashed', 'dotted') $f$;
  create function walkthru_private.annotation_stroke_point_count_before_shared_stack(p jsonb) returns boolean language sql immutable
    as $f$ select p->>'head' in ('none','diamond','square','slash') $f$;
  create function walkthru_private.annotation_text_format_valid(p jsonb) returns boolean language sql immutable
    as $f$ select p->>'head' in ('none', 'openTriangle', 'diamond', 'slash') $f$;`;

test('walkthru marks keep every line style and arrowhead', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-wtstyle-'));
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
  const accepted = (name, key, styles) => sql(
    `select string_agg(v, ' ') from unnest(array['${styles.join("','")}']) v where walkthru_private.${name}(jsonb_build_object('${key}', v));`,
  );

  // No schema walkthru_private: skips, does not fail.
  sql(migration);

  sql(OLD_CHECKS);
  sql(migration);
  sql(migration);

  assert.equal(
    accepted('annotation_stroke_point_count_base_20261017', 'lineStyle', ['solid', 'dashed', 'dotted', 'longDash', 'dashDot', 'wavy']),
    'solid dashed dotted longDash dashDot',
  );
  for (const name of ['annotation_stroke_point_count_before_shared_stack', 'annotation_text_format_valid']) {
    assert.equal(accepted(name, 'head', ['none', 'slash', 'rOpenArrow', 'rClosedArrow', 'wavy']), 'none slash rOpenArrow rClosedArrow');
  }

  // A check that has changed since stops the file, so nobody thinks it worked.
  sql(`create or replace function walkthru_private.annotation_text_format_valid(p jsonb) returns boolean language sql immutable as $f$ select true $f$;`);
  assert.notEqual(psql(migration).status, 0);
});
