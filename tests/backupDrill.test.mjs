import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { countCopyRows, drillConfig, restorableRoles, rlsTables, startStack, withoutEmptyCopies } from '../scripts/backup-drill.mjs';

test('countCopyRows counts lines between COPY and \\.', () => {
  const sql = [
    'COPY "public"."projects" ("id", "name") FROM stdin;',
    '1\ta',
    '2\tb',
    '\\.',
    'COPY auth.users (id) FROM stdin;',
    '\\.',
  ].join('\n');
  assert.deepEqual([...countCopyRows(sql)], [['public.projects', 2], ['auth.users', 0]]);
});

test('withoutEmptyCopies drops only COPY blocks with no rows', () => {
  const sql = 'COPY storage.buckets_vectors (id) FROM stdin;\n\\.\nCOPY public.a (id) FROM stdin;\n1\n\\.\n';
  assert.equal(withoutEmptyCopies(sql), 'COPY public.a (id) FROM stdin;\n1\n\\.\n');
});

test('restorableRoles drops superuser-only parameter grants', () => {
  const sql = 'ALTER ROLE "anon" SET "statement_timeout" TO \'3s\';\nGRANT SET ON PARAMETER "log_min_messages" TO "supabase_realtime_admin";\n';
  assert.equal(restorableRoles(sql), 'ALTER ROLE "anon" SET "statement_timeout" TO \'3s\';\n');
});

test('drillConfig moves the stack off the dev and E2E ports and project id', () => {
  const out = drillConfig(fs.readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8'));
  assert.match(out, /^project_id = "survey-backup-drill"$/m);
  assert.doesNotMatch(out, /^(shadow_)?port\s*=\s*543\d\d/m);
  assert.match(out, /^port = 54522$/m);
  const section = (name) => out.split(`[${name}]`)[1].split(/\n\[/)[0];
  assert.match(section('studio'), /^enabled = false$/m);
  assert.match(section('db.seed'), /^enabled = false$/m);
});

test('a stack that fails to start gets one more try, then says why', () => {
  const calls = [];
  const spawn = (fails) => (cmd, args) => {
    calls.push(args[0]);
    return args[0] === 'start' && fails-- > 0 ? { status: 1, stderr: 'image download failed\n' } : { status: 0, stderr: '' };
  };
  startStack('/x', { command: ['supabase'], spawn: spawn(1) });
  assert.deepEqual(calls.splice(0), ['start', 'stop', 'start']);
  assert.throws(() => startStack('/x', { command: ['supabase'], spawn: spawn(2) }), /did not start \(exit 1\)/);
  assert.deepEqual(calls, ['start', 'stop', 'start']);
});

test('backup drill workflow never uploads the dump', () => {
  const yml = fs.readFileSync(new URL('../.github/workflows/backup-drill.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(yml, /upload-artifact/);
  assert.match(yml, /source=\(--files .*source=\(--linked\)/);
  assert.match(yml, /backup-drill\.mjs "\$\{source\[@\]\}"/);
});

test('rlsTables names every table with row-level security, in every schema', () => {
  const sql = [
    'ALTER TABLE "public"."projects" ENABLE ROW LEVEL SECURITY;',
    'ALTER TABLE "walkthru"."nodes" ENABLE ROW LEVEL SECURITY;',
    'ALTER TABLE ONLY "plot"."jobs" ENABLE ROW LEVEL SECURITY;',
    'ALTER TABLE "public"."projects" OWNER TO "postgres";',
  ].join('\n');
  assert.deepEqual(rlsTables(sql), ['public.projects', 'walkthru.nodes', 'plot.jobs']);
});
