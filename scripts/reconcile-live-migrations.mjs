#!/usr/bin/env node
// Keeps a migration applied straight to the live database from stopping
// production deploys (KAL-947, 2026-12-17).
//
// What happened: on 2026-12-16 two migrations were applied to the shared
// database by hand (Walkthru's and Plot's KAL-907 work), under versions the
// repo did not have. `supabase db push` in Deploy production then refused to
// run ("Remote migration versions not found in local migrations directory"),
// and every deploy failed for hours until the repo was fixed by hand (#2648).
//
//   node scripts/reconcile-live-migrations.mjs --check   report drift, exit 1 if any
//   node scripts/reconcile-live-migrations.mjs --apply   fix the checkout (deploy only)
//
// --apply changes only the runner's checkout, never the database:
//   - a live version the repo lacks, whose name matches a repo file that the
//     live database lacks, is the same migration under another number: the
//     file is renamed to the live version;
//   - any other live version the repo lacks gets a file written from the
//     statements the database recorded for it.
// `supabase db push` then finds every applied version and skips them all, as
// it always skips applied ones. Nothing applied by hand runs a second time.
// The drift still counts as a fault: the Migration drift workflow opens an
// alert until the repo has the files.
//
// Reads the live list with the Supabase Management API (SUPABASE_ACCESS_TOKEN,
// SUPABASE_PROJECT_ID), the same credentials the deploy already uses.
import { readdirSync, renameSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MIGRATIONS_DIR = 'supabase/migrations';
const FILE = /^(\d{14})_(.+)\.sql$/;

export function parseMigrationFiles(files) {
  return files
    .map((file) => FILE.exec(file))
    .filter(Boolean)
    .map(([file, version, name]) => ({ file, version, name }));
}

function safeName(name) {
  const cleaned = String(name || '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || 'applied_on_live_database';
}

// remote: [{ version, name, statements }]. Returns what to do, without doing it.
export function planReconcile(localFiles, remote) {
  const local = parseMigrationFiles(localFiles);
  const localVersions = new Set(local.map((m) => m.version));
  const remoteVersions = new Set(remote.map((r) => String(r.version)));
  const remoteOnly = remote
    .filter((r) => !localVersions.has(String(r.version)))
    .sort((a, b) => String(a.version).localeCompare(String(b.version)));
  const localOnly = local.filter((m) => !remoteVersions.has(m.version));

  const renames = [];
  const writes = [];
  const claimed = new Set();
  for (const row of remoteOnly) {
    const version = String(row.version);
    const name = safeName(row.name);
    const twin = localOnly.find((m) => !claimed.has(m.file) && safeName(m.name) === name);
    if (twin) {
      claimed.add(twin.file);
      renames.push({ from: twin.file, to: `${version}_${twin.name}.sql`, version });
      continue;
    }
    const statements = Array.isArray(row.statements) ? row.statements : [];
    const sql = [
      `-- Applied to the live database by hand as version ${version} (${row.name || 'no name'}).`,
      '-- Written from supabase_migrations.schema_migrations by',
      '-- scripts/reconcile-live-migrations.mjs. Commit it to the repo under this name.',
      '',
      statements.map((s) => String(s).trim().replace(/;\s*$/, '')).filter(Boolean).join(';\n\n') + (statements.length ? ';' : ''),
      '',
    ].join('\n');
    writes.push({ file: `${version}_${name}.sql`, version, sql });
  }

  const newestRemote = [...remoteVersions].sort().at(-1) || '';
  const pending = localOnly.filter((m) => !claimed.has(m.file));
  const outOfOrder = pending.filter((m) => m.version <= newestRemote).map((m) => m.file);
  return { renames, writes, outOfOrder, pending: pending.map((m) => m.file), drift: renames.length + writes.length > 0 };
}

export function describePlan(plan) {
  const lines = [];
  for (const r of plan.renames) {
    lines.push(`- \`${r.from}\` is on the live database as version ${r.version}: rename it to \`${r.to}\`.`);
  }
  for (const w of plan.writes) {
    lines.push(`- Version ${w.version} is on the live database but not in the repo: add \`${MIGRATIONS_DIR}/${w.file}\` (its SQL is recorded in supabase_migrations.schema_migrations).`);
  }
  for (const f of plan.outOfOrder) {
    lines.push(`- \`${f}\` is not on the live database yet and sorts before its newest version, so \`supabase db push\` will refuse it: give it a later timestamp.`);
  }
  return lines.join('\n');
}

export async function fetchLiveMigrations({ token, projectRef, fetchImpl = fetch }) {
  if (!token || !projectRef) throw new Error('SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_ID are required.');
  const response = await fetchImpl(`https://api.supabase.com/v1/projects/${encodeURIComponent(projectRef)}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'select version, name, statements from supabase_migrations.schema_migrations order by version',
    }),
  });
  if (!response.ok) {
    throw new Error(`Could not read the live migration list (HTTP ${response.status}): ${(await response.text()).slice(0, 300)}`);
  }
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('The live migration list was not a list.');
  return rows;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const apply = process.argv.includes('--apply');
  let rows;
  try {
    rows = await fetchLiveMigrations({
      token: process.env.SUPABASE_ACCESS_TOKEN,
      projectRef: process.env.SUPABASE_PROJECT_ID,
    });
  } catch (error) {
    // In the deploy, never fail on the check alone: `db push` still decides.
    console.log(`::warning::${error.message}`);
    process.exit(apply ? 0 : 2);
  }
  const plan = planReconcile(readdirSync(MIGRATIONS_DIR), rows);
  const report = describePlan(plan);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  const output = process.env.GITHUB_OUTPUT;
  if (output) appendFileSync(output, `drift=${plan.drift || plan.outOfOrder.length > 0}\n`);

  if (!report) {
    console.log(`Repo and live database agree (${rows.length} applied versions; ${plan.pending.length} new in the repo).`);
    process.exit(0);
  }
  console.log(report);
  if (summary) appendFileSync(summary, `### Live database and repo migrations differ\n\n${report}\n`);
  if (process.env.DRIFT_REPORT_FILE) writeFileSync(process.env.DRIFT_REPORT_FILE, `${report}\n`);

  if (apply) {
    for (const r of plan.renames) renameSync(join(MIGRATIONS_DIR, r.from), join(MIGRATIONS_DIR, r.to));
    for (const w of plan.writes) writeFileSync(join(MIGRATIONS_DIR, w.file), w.sql);
    console.log(`::warning::Brought ${plan.renames.length + plan.writes.length} migration(s) applied straight to the live database into this checkout so the deploy can go on. Commit them to the repo.`);
    // Out-of-order files still stop db push: say so plainly and fail here.
    if (plan.outOfOrder.length) process.exit(1);
    process.exit(0);
  }
  process.exit(1);
}
