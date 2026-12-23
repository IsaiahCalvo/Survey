// What `supabase db dump` leaves out of a backup (scripts/platform-rules.mjs,
// KAL-980): our rules and triggers on Supabase's own tables, and the scheduled
// jobs. A fake database answers, so no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendPlatformRules, ask, platformRulesSql, readPlatformRules, rulesInDump } from '../scripts/platform-rules.mjs';

const RULES = [
  { name: 'policy storage.objects owner reads', sql: 'CREATE POLICY "owner reads" ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated USING ((\n  owner = auth.uid()\n));' },
  { name: 'trigger auth.users on_auth_user_created', sql: 'CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user();' },
];
const database = ({ rules = RULES, cron = true } = {}) => (sql) => (sql.includes('from cron.job')
  ? [{ sql: "select cron.schedule('sweep', '0 3 * * *', 'select 1;\nselect 2');" }]
  : [{ path: '"$user", public, extensions', cron, rules }]);

test('a dump ends with every rule and trigger, word for word', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rules-')), 'schema.sql');
  fs.writeFileSync(file, 'CREATE TABLE a ();\n');
  appendPlatformRules(file, database());
  const sql = fs.readFileSync(file, 'utf8');
  assert.match(sql, /^CREATE TABLE a \(\);\n/);
  assert.match(sql, /^SET search_path = "\$user", public, extensions;$/m);
  assert.deepEqual([...rulesInDump(sql)], RULES.map(({ name, sql: rule }) => [name, rule]));
});

test('scheduled jobs are only written down, never run by a restore', () => {
  const sql = platformRulesSql(readPlatformRules(database()));
  const jobs = sql.split('\n').filter((line) => /cron\.schedule|select 2/.test(line));
  assert.equal(jobs.length, 2);
  assert.ok(jobs.every((line) => line.startsWith('-- ')));
  assert.deepEqual(readPlatformRules(database({ cron: false })).jobs, []);
});

test('a backup without the rules fails, and a plain dump shows none', () => {
  assert.throws(() => appendPlatformRules('/dev/null', database({ rules: null })), /no rules found/);
  assert.equal(rulesInDump('CREATE POLICY "x" ON public.a;\n').size, 0);
});

// A fresh copy has pg_cron but no jobs. psql prints a bare NULL as nothing at
// all, which broke the first drill against live (2026-12-23).
test('no rows from psql reads as none', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'psql-'));
  fs.writeFileSync(path.join(dir, 'psql'), '#!/bin/sh\ncase "$*" in *"coalesce(json_agg(q), \'[]\')"*) echo "[]";; *) echo;; esac\n', { mode: 0o755 });
  const { PATH } = process.env;
  process.env.PATH = `${dir}${path.delimiter}${PATH}`;
  try {
    assert.deepEqual(ask([], ['--db-url', 'postgres://x'])('select 1 where false'), []);
  } finally {
    process.env.PATH = PATH;
  }
});

test('the backup and the restore drill both carry them', () => {
  for (const name of ['database-backup', 'backup-drill']) {
    assert.match(fs.readFileSync(new URL(`../scripts/${name}.mjs`, import.meta.url), 'utf8'), /appendPlatformRules\(/);
  }
});
