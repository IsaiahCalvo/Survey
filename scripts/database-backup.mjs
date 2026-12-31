#!/usr/bin/env node
// Copies the production database into the private Cloudflare R2 bucket
// `suite-backups` three nights a week (KAL-980). Supabase's free plan keeps no
// backups, so this takes the place of Pro's daily ones. Not every night,
// because each dump leaves Supabase unpacked and counts toward the free plan's
// 5 GB a month.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... BACKUP_WORKER_URL=... \
//     node scripts/database-backup.mjs            # dump the linked project, copy it, drop old copies
//   ... node scripts/database-backup.mjs --check  # is the newest copy fresh and there?
//   ... node scripts/database-backup.mjs --fetch <folder> [YYYY-MM-DD]   # download one, unpacked
//
// Off GitHub, R2_ENDPOINT, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY take the
// Worker's place (scripts/storage-backup.mjs).
//
// Each copy is survey/database/<day>.tar.gz: roles.sql, schema.sql and
// data.sql, the three files scripts/backup-drill.mjs proves restore. schema.sql
// ends with what the CLI leaves out (scripts/platform-rules.mjs). Kept: the
// newest KEEP_NEWEST, and Sunday's for KEEP_WEEKS weeks, so a deleted account's
// rows leave the backup within about five weeks, as its files do.
// R2 use is reserved with public.r2_reserve like the storage backup, under a
// ledger row of its own. The dump holds everyone's rows: it never becomes a
// workflow artifact, and the log shows sizes and counts only.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { deleteObject, headObject, r2Request } from '../supabase/functions/_shared/r2.js';
import { appendPlatformRules, ask } from './platform-rules.mjs';
import { backupR2Config, supabaseApi } from './storage-backup.mjs';

export const PREFIX = 'survey/database/';
export const LEDGER_PATH = '_database-backup';
export const KEEP_NEWEST = 7;
export const KEEP_WEEKS = 5;
// Every CLI command on the linked project signs in as one shared user with a
// new password, so a production deploy at the same moment locks the dump out
// (2026-12-30). It is over within a minute or two: wait, then dump again.
export const RETRY_WAITS_MS = [90_000, 180_000];
const DUMPS = {
  'roles.sql': ['--role-only'],
  'schema.sql': [],
  'data.sql': ['--use-copy', '--data-only'],
};
const objectKey = (prefix, day) => `${prefix}${day}.tar.gz`;
const manifestKey = (prefix) => `${prefix}manifest.json`;

/** Which days' copies to drop, given the days held (YYYY-MM-DD). The newest is never dropped. */
export function expiredDays(days, today = new Date()) {
  const sorted = [...days].sort().reverse();
  const weekly = new Date(today.getTime() - KEEP_WEEKS * 7 * 86_400_000).toISOString().slice(0, 10);
  return sorted.slice(KEEP_NEWEST).filter((day) => day < weekly || new Date(`${day}T00:00:00Z`).getUTCDay() !== 0);
}

function run(cmd, args) {
  const result = spawnSync(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' });
  // Never the tool's own words: they can hold a row or the connection address.
  if (result.status !== 0) throw new Error(`${path.basename(cmd)} ${args.slice(0, 2).join(' ')} (${path.basename(args.at(-1))}) exited ${result.status}: ${failureKind(result.stderr)}`);
}

/** Why a tool failed, in fixed words that are safe in a public log. */
export function failureKind(stderr = '') {
  if (/password authentication failed|SQLSTATE 28P01/i.test(stderr)) return 'signed out by another job';
  if (/toomanyrequests|error pulling|pull access|manifest unknown/i.test(stderr)) return 'could not fetch the dump tool';
  if (/timeout|timed out|connection refused|could not connect|failed to connect|connection reset|server closed/i.test(stderr)) return 'could not reach the database';
  return 'unknown reason';
}

/** Dumps the linked project into one packed file and returns its bytes. */
export function dumpLinkedDatabase() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'database-backup-'));
  try {
    for (const [file, flags] of Object.entries(DUMPS)) {
      run('supabase', ['db', 'dump', '--linked', ...flags, '-f', path.join(work, file)]);
      if (!fs.statSync(path.join(work, file)).size) throw new Error(`${file} came back empty`);
      // Before data.sql, nearly all of the traffic, so a failure here costs little to run again.
      if (file === 'schema.sql') appendPlatformRules(path.join(work, file), ask(['supabase'], ['--linked']));
    }
    const packed = path.join(work, 'dump.tar.gz');
    run('tar', ['-czf', packed, '-C', work, ...Object.keys(DUMPS)]);
    return { bytes: fs.readFileSync(packed), rawSize: Object.keys(DUMPS).reduce((sum, file) => sum + fs.statSync(path.join(work, file)).size, 0) };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** Runs the whole dump again after each wait, so its three files stay from one try. */
async function dumpWithRetries(dump, waits, log) {
  for (let tried = 0; ; tried += 1) {
    try {
      return dump();
    } catch (err) {
      if (tried >= waits.length) throw err;
      log(`[database-backup] ${err.message}; trying again in ${waits[tried] / 1000} s`);
      await new Promise((resolve) => { setTimeout(resolve, waits[tried]); });
    }
  }
}

async function readManifest(r2, prefix, fetchImpl) {
  const res = await r2Request(r2, 'GET', manifestKey(prefix), { fetchImpl });
  if (res.status === 404) { await res.body?.cancel(); return { copies: {} }; }
  if (!res.ok) throw new Error(`manifest read ${res.status}`);
  const manifest = await res.json();
  if (!manifest || typeof manifest.copies !== 'object') throw new Error('manifest is not a database backup manifest');
  return manifest;
}

async function put(r2, key, body, type, fetchImpl) {
  const res = await r2Request(r2, 'PUT', key, { headers: { 'content-type': type }, body, fetchImpl });
  await res.body?.cancel();
  if (!res.ok) throw new Error(`copy to R2 ${res.status}`);
}

const total = (copies) => Object.values(copies).reduce((sum, copy) => sum + copy.size, 0);

export async function backupDatabase({
  supabaseUrl, serviceKey, r2, dump = dumpLinkedDatabase, today = new Date(), log = console.log, fetchImpl = fetch, prefix = PREFIX,
  retryWaits = RETRY_WAITS_MS,
}) {
  const api = supabaseApi({ supabaseUrl, serviceKey, fetchImpl });
  if (!await api.reserve(0, 1)) throw new Error("over Survey's R2 share; nothing copied");
  const manifest = await readManifest(r2, prefix, fetchImpl);
  const { bytes, rawSize } = await dumpWithRetries(dump, retryWaits, log);
  const day = today.toISOString().slice(0, 10);
  const copies = { ...manifest.copies, [day]: { size: bytes.length, at: today.toISOString() } };
  if (!await api.reserve(2, 1, LEDGER_PATH, total(copies))) throw new Error("over Survey's R2 share; nothing copied");
  await put(r2, objectKey(prefix, day), bytes, 'application/gzip', fetchImpl);
  const head = await headObject(r2, objectKey(prefix, day), { fetchImpl });
  if (!head.exists || head.size !== bytes.length) throw new Error('the copy in R2 is not the size that was sent');
  // Old copies go only once the new one is there.
  const dropped = expiredDays(Object.keys(copies), today);
  for (const old of dropped) {
    await deleteObject(r2, objectKey(prefix, old), { fetchImpl });
    delete copies[old];
  }
  await put(r2, manifestKey(prefix), JSON.stringify({ copies }), 'application/json', fetchImpl);
  await api.reserve(0, 0, LEDGER_PATH, total(copies));
  // The raw size is what left Supabase, and counts toward its 5 GB a month.
  log(`[database-backup] sent ${(rawSize / 1e6).toFixed(1)} MB out of Supabase, kept ${(bytes.length / 1e6).toFixed(1)} MB; `
    + `${Object.keys(copies).length} copies held, ${dropped.length} old ones dropped`);
  return { copies, dropped };
}

export async function checkDatabaseBackup({
  supabaseUrl, serviceKey, r2, maxAgeHours = 84, now = new Date(), log = console.log, fetchImpl = fetch, prefix = PREFIX,
}) {
  const api = supabaseApi({ supabaseUrl, serviceKey, fetchImpl });
  if (!await api.reserve(0, 2)) throw new Error("over Survey's R2 share");
  const { copies } = await readManifest(r2, prefix, fetchImpl);
  const newest = Object.keys(copies).sort().at(-1);
  let problem = '';
  if (!newest) problem = 'no backup has run yet';
  else {
    const hours = (now - new Date(copies[newest].at)) / 3_600_000;
    const head = await headObject(r2, objectKey(prefix, newest), { fetchImpl });
    if (hours > maxAgeHours) problem = `the newest copy is ${Math.floor(hours)} hours old`;
    else if (!head.exists || head.size !== copies[newest].size) problem = 'the newest copy is missing or the wrong size';
  }
  log(`[database-backup] check: ${Object.keys(copies).length} copies, newest ${newest ?? 'never'}; ${problem || 'ok'}`);
  return problem;
}

export async function fetchDatabaseBackup({ supabaseUrl, serviceKey, r2, folder, day, fetchImpl = fetch, prefix = PREFIX }) {
  if (!folder) throw new Error('--fetch needs a folder to unpack into');
  // While the database is down the ledger can't be asked. One read is allowed.
  await supabaseApi({ supabaseUrl, serviceKey, fetchImpl }).reserve(0, 2).catch(() => {});
  const { copies } = await readManifest(r2, prefix, fetchImpl);
  const wanted = day ?? Object.keys(copies).sort().at(-1);
  if (!copies[wanted]) throw new Error(`no copy for ${wanted ?? 'any day'}; held: ${Object.keys(copies).sort().join(', ') || 'none'}`);
  const res = await r2Request(r2, 'GET', objectKey(prefix, wanted), { fetchImpl });
  if (!res.ok) throw new Error(`copy read ${res.status}`);
  fs.mkdirSync(folder, { recursive: true });
  const packed = path.join(folder, `${wanted}.tar.gz`);
  fs.writeFileSync(packed, Buffer.from(await res.arrayBuffer()), { mode: 0o600 });
  run('tar', ['-xzf', packed, '-C', folder]);
  return wanted;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const main = async () => {
    const options = { supabaseUrl: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY, r2: backupR2Config(process.env) };
    if (args[0] === '--check') return (await checkDatabaseBackup(options)) ? 1 : 0;
    if (args[0] === '--fetch') {
      console.log(`[database-backup] unpacked ${await fetchDatabaseBackup({ ...options, folder: args[1], day: args[2] })}`);
      return 0;
    }
    await backupDatabase(options);
    return 0;
  };
  main().then((code) => process.exit(code)).catch((err) => {
    console.error(`[database-backup] ${err.message}`);
    process.exit(1);
  });
}
