#!/usr/bin/env node
// evals/db/walkthru-schema.mjs — puts Walkthru's tables beside Survey's on the
// local stack, the way the live database holds them (schema walkthru).
//
//   node evals/db/walkthru-schema.mjs
//
// The live schema was copied in once and has no file of its own, so this
// replays Walkthru's migrations (they write to public) with the schema names
// changed, then the Survey migrations that touch walkthru. A few of the old
// files can't run a second way round (duplicates, storage policies Survey
// replaced); they are listed and are harmless. Local stack only: it talks to
// the local database's container and nothing else.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const WALKTHRU = path.resolve(process.env.WALKTHRU_DIR || path.join(ROOT, '../Walkthu'));
const DB = 'supabase_db_survey-e2e';

function psql(sql, { oneTransaction = true } = {}) {
  const args = ['exec', '-i', DB, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'];
  return spawnSync('docker', oneTransaction ? [...args, '-1'] : args, { input: sql, encoding: 'utf8', maxBuffer: 1 << 28 });
}

/** Walkthru's own SQL, moved from public/private to walkthru/walkthru_private. */
export function toSuiteSchema(sql) {
  return sql
    .replace(/\bapp_private\b/g, 'walkthru_app_private')
    .replace(/(?<![\w.])private\./g, 'walkthru_private.')
    .replace(/\bschema (if not exists )?private\b/gi, 'schema $1walkthru_private')
    .replace(/(?<![\w.'])public\./g, 'walkthru.')
    .replaceAll('"public".', '"walkthru".')
    .replaceAll("'public.", "'walkthru.")
    .replace(/\bschema public\b/gi, 'schema walkthru')
    .replace(/((?:schemaname|table_schema|nspname)\s*=\s*)'public'/gi, "$1'walkthru'")
    .replace(/((?:schemaname|table_schema|nspname)\s*=\s*)'private'/gi, "$1'walkthru_private'")
    .replace(/(search_path\s*(?:=|to)\s*)([^;\n]*?)\bpublic\b/gi, '$1$2walkthru, public')
    .replace(/(search_path\s*(?:=|to)\s*)([^;\n]*?)(?<!_)\bprivate\b/gi, '$1$2walkthru_private');
}

const hasOwnTransaction = (sql) => /^\s*(begin|commit);/im.test(sql);

const RESET = `
drop schema if exists walkthru cascade;
drop schema if exists walkthru_private cascade;
drop schema if exists walkthru_app_private cascade;
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'walkthrough%' loop
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;
end $$;
create schema walkthru;
create schema walkthru_private;
grant usage on schema walkthru to anon, authenticated, service_role;
alter default privileges in schema walkthru grant all on tables to anon, authenticated, service_role;
alter default privileges in schema walkthru grant all on functions to anon, authenticated, service_role;
`;

// The step that moves uploads to the new ledger waits a day on live; a fresh
// local database has nothing to wait for.
const LEDGER_READY = `
do $$ begin
  update walkthru_private.audio_upload_rollout_config set ledger_backfilled_at = now() - interval '29 hours' where singleton;
  delete from walkthru_private.audio_upload_rollout_metrics;
exception when undefined_table then null; end $$;
`;

function main() {
  const reset = psql(RESET);
  if (reset.status !== 0) throw new Error(reset.stderr);

  const migrations = path.join(WALKTHRU, 'supabase/migrations');
  const contract = path.join(WALKTHRU, 'supabase/contract');
  const own = [
    ...fs.readdirSync(migrations).map((name) => path.join(migrations, name)),
    ...fs.readdirSync(contract).filter((name) => name.startsWith('20260712023000')).map((name) => path.join(contract, name)),
  ].filter((file) => file.endsWith('.sql')).sort((a, b) => path.basename(a).localeCompare(path.basename(b)));
  const skipped = [];
  for (const file of own) {
    const sql = toSuiteSchema(fs.readFileSync(file, 'utf8'));
    const before = `set search_path = walkthru, public, extensions;\n${file.startsWith(contract) ? LEDGER_READY : ''}`;
    if (psql(before + sql, { oneTransaction: !hasOwnTransaction(sql) }).status !== 0) skipped.push(path.basename(file));
  }

  const survey = path.join(ROOT, 'supabase/migrations');
  for (const name of fs.readdirSync(survey).sort()) {
    const sql = fs.readFileSync(path.join(survey, name), 'utf8');
    if (!sql.includes('walkthru')) continue;
    if (psql(sql, { oneTransaction: !hasOwnTransaction(sql) }).status !== 0) skipped.push(name);
  }

  const done = psql(`alter role authenticator set pgrst.db_schemas = 'public,graphql_public,walkthru';
    notify pgrst, 'reload config'; notify pgrst, 'reload schema';`);
  if (done.status !== 0) throw new Error(done.stderr);
  console.log(`Walkthru's tables are in. ${skipped.length} old files did not apply:\n  ${skipped.join('\n  ')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
