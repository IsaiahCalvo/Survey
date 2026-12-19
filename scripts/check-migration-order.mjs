#!/usr/bin/env node
// Fails a pull request that adds a migration numbered at or before the newest
// migration already on the base branch. `supabase db push` refuses such a file
// ("Found local migration files to be inserted before the last migration on
// remote database"), which stops every production deploy at the migration
// step. That happened on 2026-10-20 (#879 vs #877). Fix: rename the new file
// to a timestamp later than the one this check names.
//
//   node scripts/check-migration-order.mjs [baseRef]   (default origin/main)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';

const MIGRATION = /^(\d{14})_[^/]+\.sql$/;

// The one migration allowed to sort before the others: it recreates what
// production had before the chain began, so a fresh database builds from
// supabase/migrations/ alone. Production already has those objects, and its
// version was recorded as applied there by hand (INSERT INTO
// supabase_migrations.schema_migrations), so `supabase db push` skips it.
export const BASELINE_MIGRATION = '20241220000000_baseline.sql';

// These exact Walkthru migrations already ran on the shared production database.
const SHARED_MIGRATIONS = {
  '20261204010000_walkthru_invite_confirmed_email_and_r2_ns.sql': '22678d655eb18d2d6f19c38d7e6aea3425b157213c1baf86d167deb58a1ef939',
  '20261204010100_walkthru_agent_write_tools.sql': 'fcbbb1dc5a6fd585fbb6feed5399bebfb17a75556c39bde1c8ad956e67dbb476',
  // KAL-947: Walkthru's KAL-907 Home labels, applied here as 20261217012153.
  '20261217012153_kal_907_home_labels_and_opens.sql': 'fccec4809fd2a27b9b04550a50ad7a3ab2ce40ce5f2ca20c3bff304ce311e3cb',
};

export function isSharedMigration(file, contents) {
  const expected = SHARED_MIGRATIONS[basename(file)];
  return Boolean(expected && createHash('sha256').update(contents).digest('hex') === expected);
}

export function findOutOfOrderMigrations(baseFiles, addedFiles) {
  const versions = (files) => files.map((f) => basename(f)).filter((n) => MIGRATION.test(n)).sort();
  const base = versions(baseFiles).filter((n) => n !== BASELINE_MIGRATION);
  const newest = base[base.length - 1] || '';
  const newestVersion = newest.slice(0, 14);
  const late = versions(addedFiles)
    .filter((n) => n !== BASELINE_MIGRATION)
    .filter((n) => !base.includes(n) && n.slice(0, 14) <= newestVersion);
  return { newest, late };
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const baseRef = process.argv[2] || 'origin/main';
  const dir = 'supabase/migrations/';
  const baseFiles = git(['ls-tree', '--name-only', baseRef, dir]);
  const added = git(['diff', '--name-only', '--diff-filter=A', baseRef, 'HEAD', '--', dir]);
  const newMigrations = added.filter((file) => !isSharedMigration(file, readFileSync(file)));
  const { newest, late } = findOutOfOrderMigrations(baseFiles, newMigrations);
  if (late.length) {
    console.error(`These new migrations sort at or before ${newest}, the newest on ${baseRef}:`);
    for (const name of late) console.error(`  ${name}`);
    console.error('supabase db push would refuse them and block production deploys. Rename each to a later timestamp.');
    process.exit(1);
  }
  console.log(`Migration order OK (${added.length} new; newest on ${baseRef} is ${newest || 'none'}).`);
}
