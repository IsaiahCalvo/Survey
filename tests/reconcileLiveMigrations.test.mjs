// KAL-947: a migration applied straight to the live database must not stop
// production deploys (2026-12-16), and the hourly monitor must say so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  planReconcile,
  describePlan,
  fetchLiveMigrations,
} from '../scripts/reconcile-live-migrations.mjs';

const live = (version, name, statements = ['select 1']) => ({ version, name, statements });

test('repo and live database agree: nothing to do', () => {
  const plan = planReconcile(
    ['20261201000000_a.sql', '20261202000000_b.sql', '20261203000000_new.sql', 'README.md'],
    [live('20261201000000', 'a'), live('20261202000000', 'b')],
  );
  assert.equal(plan.drift, false);
  assert.deepEqual(plan.renames, []);
  assert.deepEqual(plan.writes, []);
  assert.deepEqual(plan.outOfOrder, []);
  assert.deepEqual(plan.pending, ['20261203000000_new.sql']);
  assert.equal(describePlan(plan), '');
});

test('replays 2026-12-16: a renumbered copy is renamed, a migration from another repo is written', () => {
  const plan = planReconcile(
    [
      '20261216000000_older.sql',
      '20261217120000_plot_kal_907_job_labels_and_opens.sql',
    ],
    [
      live('20261216000000', 'older'),
      live('20261217012153', 'kal_907_home_labels_and_opens', [
        'alter table walkthru.homes add column labels text[]',
        'create index if not exists homes_labels on walkthru.homes using gin (labels);',
      ]),
      live('20261217022639', 'plot_kal_907_job_labels_and_opens'),
    ],
  );
  assert.equal(plan.drift, true);
  assert.deepEqual(plan.renames, [{
    from: '20261217120000_plot_kal_907_job_labels_and_opens.sql',
    to: '20261217022639_plot_kal_907_job_labels_and_opens.sql',
    version: '20261217022639',
  }]);
  assert.equal(plan.writes.length, 1);
  assert.equal(plan.writes[0].file, '20261217012153_kal_907_home_labels_and_opens.sql');
  assert.match(plan.writes[0].sql, /alter table walkthru\.homes add column labels text\[\];\n\ncreate index/);
  assert.match(plan.writes[0].sql, /using gin \(labels\);\n$/);
  // The renamed file is no longer pending, so nothing is left out of order.
  assert.deepEqual(plan.outOfOrder, []);
  assert.deepEqual(plan.pending, []);
  const report = describePlan(plan);
  assert.match(report, /rename it to `20261217022639_plot_kal_907_job_labels_and_opens.sql`/);
  assert.match(report, /add `supabase\/migrations\/20261217012153_kal_907_home_labels_and_opens.sql`/);
});

test('a new repo migration that sorts before the newest live one is reported', () => {
  const plan = planReconcile(
    ['20261201000000_a.sql', '20261201120000_late.sql'],
    [live('20261201000000', 'a'), live('20261202000000', 'b')],
  );
  assert.deepEqual(plan.outOfOrder, ['20261201120000_late.sql']);
  assert.match(describePlan(plan), /give it a later timestamp/);
});

test('one repo file is never claimed by two live versions, and odd names are made safe', () => {
  const plan = planReconcile(
    ['20261201000000_fix.sql'],
    [live('20261202000000', 'fix'), live('20261203000000', 'fix'), live('20261204000000', '../Weird Name!', [])],
  );
  assert.equal(plan.renames.length, 1);
  assert.equal(plan.renames[0].to, '20261202000000_fix.sql');
  assert.deepEqual(plan.writes.map((w) => w.file), [
    '20261203000000_fix.sql',
    '20261204000000_weird_name.sql',
  ]);
});

test('reads the live list with the deploy token, and fails loudly on an error', async () => {
  const calls = [];
  const rows = await fetchLiveMigrations({
    token: 'tok',
    projectRef: 'ref',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return { ok: true, json: async () => [live('1', 'a')] };
    },
  });
  assert.equal(rows.length, 1);
  assert.equal(calls[0].url, 'https://api.supabase.com/v1/projects/ref/database/query');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
  assert.match(JSON.parse(calls[0].init.body).query, /from supabase_migrations\.schema_migrations/);

  await assert.rejects(
    fetchLiveMigrations({ token: 'tok', projectRef: 'ref', fetchImpl: async () => ({ ok: false, status: 401, text: async () => 'no' }) }),
    /HTTP 401/,
  );
  await assert.rejects(fetchLiveMigrations({ token: '', projectRef: 'ref' }), /required/);
});

test('the deploy reconciles before db push, and the monitor raises the drift alert', () => {
  const deploy = readFileSync('.github/workflows/deploy-production.yml', 'utf8');
  const reconcile = deploy.indexOf('node scripts/reconcile-live-migrations.mjs --apply');
  const link = deploy.indexOf('supabase link --project-ref');
  const push = deploy.indexOf('supabase db push --linked --yes');
  assert.ok(link > 0 && reconcile > link && push > reconcile, 'link, then reconcile, then db push');

  const monitor = readFileSync('.github/workflows/monitor.yml', 'utf8');
  assert.match(monitor, /node scripts\/reconcile-live-migrations\.mjs --check/);
  assert.match(monitor, /Alert: live database and repo migrations differ/);
});
