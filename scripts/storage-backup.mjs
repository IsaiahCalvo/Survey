#!/usr/bin/env node
// Weekly backup of stored files (PDFs, survey photos/video/audio, brand art)
// into a private Cloudflare R2 bucket (KAL-944, docs/STORAGE-COSTS.md).
// Supabase's free plan has 1 GB of storage and 5 GB of downloads a month, so
// the backup no longer lives inside Supabase (the old `storage-backup` bucket)
// and only new or changed files are downloaded.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... BACKUP_WORKER_URL=... node scripts/storage-backup.mjs [--dry-run]
//   ... node scripts/storage-backup.mjs --restore documents/<user id>/   # put files back
//   ... node scripts/storage-backup.mjs --check                         # is the backup fresh and readable?
//
// On GitHub there is no R2 key: the jobs go through the Worker in
// cloudflare/survey-backup, which knows them by GitHub's own identity token.
// Anywhere else, give R2_ENDPOINT, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY
// instead of BACKUP_WORKER_URL.
//
// R2_BACKUP_BUCKET names the bucket (default suite-backups). It is never
// R2_BUCKET, the PDF mirror. Survey's files sit under survey/storage/:
//   objects/<bucket>/<path>   one copy of each stored file
//   manifest.json             size, eTag and change time of each copy
// A run lists every bucket with the service role (size and eTag come with the
// list), skips the files whose size and eTag match the manifest, and
// downloads only new or changed ones. app-public (installers, feeds) and the
// old storage-backup bucket are skipped. A file removed from its bucket stays
// in R2 for RETAIN_DAYS, marked removed in the manifest, then is deleted, so a
// deleted account's files leave the backup within about five weeks.
//
// Every R2 operation is reserved first with public.r2_reserve, as the PDF
// mirror does (docs/PDF-R2.md). The backup's bytes are one row of the same
// ledger (pdf_r2_copies, path LEDGER_PATH), so the mirror and the backup
// together stay inside Survey's share of R2's free tier. Past it, the run
// stops and fails. If the way into R2 is missing the run fails and says so; it
// never writes the backup into Supabase. The repo is public and so is the
// workflow log: this prints counts only, never paths.
import { pathToFileURL } from 'node:url';
import { deleteObject, headObject, putObjectStream, r2ConfigFromEnv, r2Request } from '../supabase/functions/_shared/r2.js';
import { copyWriteOps, normalizeEtag } from '../supabase/functions/_shared/pdfFileUrl.js';

export const DEFAULT_BACKUP_BUCKET = 'suite-backups';
export const LEGACY_BACKUP_BUCKET = 'storage-backup';
export const SKIP_BUCKETS = new Set(['app-public', LEGACY_BACKUP_BUCKET]);
export const PREFIX = 'survey/storage/';
export const LEDGER_PATH = '_storage-backup';
export const RETAIN_DAYS = 30;
export const R2_SECRETS = ['R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'];
const PAGE = 1000;
const SAVE_EVERY = 25;

/**
 * GitHub's identity token for this run, made for the backup Worker. It lasts a
 * few minutes, so a long run asks for a new one as each nears its end.
 */
export function githubIdentity({ env = process.env, fetchImpl = fetch, now = () => Date.now() } = {}) {
  let held = null;
  return async () => {
    if (held && held.until > now()) return held.token;
    const res = await fetchImpl(`${env.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=survey-backup`, {
      headers: { Authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` },
    });
    if (!res.ok) throw new Error(`GitHub identity token ${res.status}`);
    const token = (await res.json()).value;
    const { exp } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    held = { token, until: exp * 1000 - 60_000 };
    return token;
  };
}

/** The R2 bucket the backup writes to. Throws, naming what is missing, rather than fall back. */
export function backupR2Config(env = process.env) {
  const worker = String(env.BACKUP_WORKER_URL ?? '').trim().replace(/\/+$/, '');
  if (worker) {
    if (!worker.startsWith('https://')) throw new Error('BACKUP_WORKER_URL must be an https:// address');
    if (!env.ACTIONS_ID_TOKEN_REQUEST_URL) throw new Error('The backup Worker only answers GitHub jobs that have "id-token: write"');
    return { endpoint: worker, serverEndpoint: worker, bucket: DEFAULT_BACKUP_BUCKET, bearer: githubIdentity({ env }) };
  }
  const missing = R2_SECRETS.filter((name) => !String(env[name] ?? '').trim());
  if (missing.length) {
    throw new Error(`R2 is not set up for the storage backup: missing ${missing.join(', ')}. `
      + 'On GitHub, set the variable BACKUP_WORKER_URL instead (docs/STORAGE-COSTS.md). The backup never writes into Supabase.');
  }
  const bucket = String(env.R2_BACKUP_BUCKET || '').trim() || DEFAULT_BACKUP_BUCKET;
  const config = r2ConfigFromEnv((name) => (name === 'R2_BUCKET' ? bucket : env[name]));
  if (!config) throw new Error('R2_ENDPOINT must be an https:// address');
  return config;
}

const objectKey = (prefix, key) => `${prefix}objects/${key}`;
const manifestKey = (prefix) => `${prefix}manifest.json`;
const isPlaceholder = (name) => name === '.emptyFolderPlaceholder' || name.endsWith('/.emptyFolderPlaceholder');

/** Same file as the copy? Size must match; then the eTag decides, or the change time when either has none. */
export function sameVersion(kept, source) {
  if (!kept || Number(kept.size) !== Number(source.size)) return false;
  const a = normalizeEtag(kept.etag);
  const b = normalizeEtag(source.etag);
  if (a && b) return a === b;
  return Boolean(kept.updated_at && source.updated_at) && new Date(kept.updated_at) >= new Date(source.updated_at);
}

/**
 * What to copy, keep, mark removed, bring back and delete, from the list of
 * stored files and the manifest of what R2 holds.
 * @param {{bucket: string, name: string, size: number, etag?: string|null, updated_at?: string}[]} sources
 * @param {{objects?: Record<string, any>}} manifest
 */
export function planBackup(sources, manifest, today = new Date()) {
  const objects = manifest?.objects ?? {};
  const copy = [];
  const revive = [];
  let unchanged = 0;
  const wanted = new Set();
  for (const src of sources) {
    if (SKIP_BUCKETS.has(src.bucket) || isPlaceholder(src.name)) continue;
    const key = `${src.bucket}/${src.name}`;
    wanted.add(key);
    const kept = objects[key];
    if (sameVersion(kept, src)) {
      if (kept.removed_on) revive.push(key);
      else unchanged += 1;
    } else {
      copy.push({ ...src, key, oldSize: kept ? Number(kept.size) || 0 : 0 });
    }
  }
  const day = today.toISOString().slice(0, 10);
  const cutoff = new Date(today.getTime() - RETAIN_DAYS * 86_400_000).toISOString().slice(0, 10);
  const retire = [];
  const purge = [];
  for (const [key, kept] of Object.entries(objects)) {
    if (wanted.has(key)) continue;
    if (!kept.removed_on) retire.push(key);
    else if (kept.removed_on < cutoff) purge.push(key);
  }
  return { copy, revive, retire, purge, unchanged, day };
}

export const storedBytes = (manifest) => Object.values(manifest?.objects ?? {})
  .reduce((sum, entry) => sum + (Number(entry.size) || 0), 0);

export function supabaseApi({ supabaseUrl, serviceKey, fetchImpl = fetch }) {
  const base = String(supabaseUrl || '').replace(/\/+$/, '');
  if (!base || !serviceKey) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');
  return {
    async buckets() {
      const res = await fetchImpl(`${base}/storage/v1/bucket`, { headers });
      if (!res.ok) throw new Error(`bucket list ${res.status}`);
      return (await res.json()).map((b) => b.id);
    },
    // Every file in a bucket, walking folders (Storage lists one level at a time).
    async list(bucket, prefix = '') {
      const found = [];
      for (let offset = 0; ; offset += PAGE) {
        const res = await fetchImpl(`${base}/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefix, limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } }),
        });
        if (!res.ok) throw new Error(`object list ${res.status}`);
        const page = await res.json();
        for (const item of page) {
          const name = prefix ? `${prefix}/${item.name}` : item.name;
          if (item.id == null) found.push(...await this.list(bucket, name));
          else {
            found.push({
              bucket, name, size: Number(item.metadata?.size) || 0,
              etag: normalizeEtag(item.metadata?.eTag), updated_at: item.updated_at || item.created_at || null,
            });
          }
        }
        if (page.length < PAGE) return found;
      }
    },
    download: (bucket, name) => fetchImpl(`${base}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${encodePath(name)}`, { headers }),
    upload: (bucket, name, body, type, length) => fetchImpl(`${base}/storage/v1/object/${encodeURIComponent(bucket)}/${encodePath(name)}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': type || 'application/octet-stream', 'x-upsert': 'false', ...(length ? { 'Content-Length': length } : {}) },
      body,
      duplex: 'half',
    }),
    /** public.r2_reserve: false = over Survey's R2 share. Throws when the ledger cannot be reached. */
    async reserve(classA, classB, path = null, bytes = 0) {
      const res = await fetchImpl(`${base}/rest/v1/rpc/r2_reserve`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_class_a: classA, p_class_b: classB, p_path: path, p_bytes: bytes }),
      });
      if (!res.ok) throw new Error(`r2_reserve ${res.status}`);
      return (await res.json()) === true;
    },
  };
}

export async function readManifest(r2, { prefix = PREFIX, fetchImpl = fetch } = {}) {
  const res = await r2Request(r2, 'GET', manifestKey(prefix), { fetchImpl });
  if (res.status === 404) { await res.body?.cancel(); return { version: 1, objects: {} }; }
  if (!res.ok) throw new Error(`manifest read ${res.status}`);
  const manifest = await res.json();
  if (!manifest || typeof manifest.objects !== 'object') throw new Error('manifest is not a storage backup manifest');
  return manifest;
}

async function writeManifest(r2, manifest, { prefix = PREFIX, fetchImpl = fetch } = {}) {
  const body = JSON.stringify({ ...manifest, version: 1, updated_at: new Date().toISOString() });
  const res = await r2Request(r2, 'PUT', manifestKey(prefix), { headers: { 'content-type': 'application/json' }, body, fetchImpl });
  if (!res.ok) throw new Error(`manifest write ${res.status}`);
  await res.body?.cancel();
}

async function listSources(api) {
  const sources = [];
  for (const bucket of await api.buckets()) {
    if (SKIP_BUCKETS.has(bucket)) continue;
    sources.push(...await api.list(bucket));
  }
  return sources;
}

/**
 * One backup run.
 * @param {{supabaseUrl: string, serviceKey: string, r2: any, dryRun?: boolean, today?: Date,
 *   log?: (line: string) => void, fetchImpl?: typeof fetch, prefix?: string, concurrency?: number}} options
 */
export async function runBackup({
  supabaseUrl, serviceKey, r2, dryRun = false, today = new Date(), log = console.log, fetchImpl = fetch,
  prefix = PREFIX, concurrency = 4,
}) {
  if (!r2) throw new Error('No R2 config; the backup never writes into Supabase');
  const api = supabaseApi({ supabaseUrl, serviceKey, fetchImpl });
  if (!dryRun && !await api.reserve(0, 1)) throw new Error("over Survey's R2 share; nothing copied");
  const manifest = await readManifest(r2, { prefix, fetchImpl });
  const sources = await listSources(api);
  const plan = planBackup(sources, manifest, today);
  const copyBytes = plan.copy.reduce((sum, item) => sum + item.size, 0);
  log(`[storage-backup] ${sources.length} stored files; unchanged ${plan.unchanged}, copy ${plan.copy.length} (${(copyBytes / 1e6).toFixed(1)} MB), `
    + `back ${plan.revive.length}, removed ${plan.retire.length}, purge ${plan.purge.length}${dryRun ? ' (dry run)' : ''}`);
  if (dryRun) return { ...plan, copied: 0, failed: 0 };

  const objects = manifest.objects;
  for (const key of plan.revive) delete objects[key].removed_on;
  for (const key of plan.retire) objects[key].removed_on = plan.day;

  // The ledger row for the backup's bytes only ever grows during the copies
  // (a refused reservation stops them) and is set exactly at the end.
  let projected = storedBytes(manifest);
  let ledger = projected;
  if (!await api.reserve(1, 0, LEDGER_PATH, ledger)) throw new Error("over Survey's R2 share; nothing copied");
  let reserving = Promise.resolve();
  const reserveFor = (item) => {
    const step = reserving.then(async () => {
      projected += item.size - item.oldSize;
      const bytes = Math.max(ledger, projected);
      const ok = await api.reserve(copyWriteOps(item.size), 0, LEDGER_PATH, bytes);
      if (ok) ledger = bytes;
      else projected -= item.size - item.oldSize;
      return ok;
    });
    reserving = step.catch(() => {});
    return step;
  };

  let copied = 0;
  let failed = 0;
  let overBudget = false;
  let sinceSave = 0;
  let saving = Promise.resolve();
  const save = () => {
    saving = saving.catch(() => {}).then(async () => {
      if (!await api.reserve(1, 0)) throw new Error("over Survey's R2 share; manifest not saved");
      await writeManifest(r2, manifest, { prefix, fetchImpl });
    });
    return saving;
  };

  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < plan.copy.length && !overBudget) {
      const item = plan.copy[next++];
      try {
        if (!await reserveFor(item)) { overBudget = true; break; }
        const res = await api.download(item.bucket, item.name);
        if (!res.ok || !res.body) {
          await res.body?.cancel();
          if (res.status === 400 || res.status === 404) { // removed since the list: keep any older copy as removed
            if (objects[item.key]) objects[item.key].removed_on ??= plan.day;
            continue;
          }
          failed += 1;
          continue;
        }
        const etag = normalizeEtag(res.headers.get('etag')) ?? item.etag ?? null;
        const put = await putObjectStream(r2, objectKey(prefix, item.key), res.body, {
          meta: { 'src-etag': etag ?? '' }, contentType: res.headers.get('content-type') || 'application/octet-stream', fetchImpl,
        });
        objects[item.key] = { size: put.size, etag, updated_at: item.updated_at, backed_up_at: new Date().toISOString() };
        copied += 1;
        if (++sinceSave >= SAVE_EVERY) { sinceSave = 0; await save(); }
      } catch {
        failed += 1;
      }
    }
  }));

  for (const key of plan.purge) {
    try {
      await deleteObject(r2, objectKey(prefix, key), { fetchImpl }); // deletes are free
      delete objects[key];
    } catch {
      failed += 1;
    }
  }
  await save();
  await api.reserve(0, 0, LEDGER_PATH, storedBytes(manifest));
  if (overBudget) failed += plan.copy.length - copied;
  log(`[storage-backup] done; copied ${copied}, ${failed} failed${overBudget ? "; stopped at Survey's R2 share" : ''}`);
  if (overBudget) throw new Error("over Survey's R2 share; some files were not copied");
  return { ...plan, copied, failed };
}

/**
 * Copy backups whose key starts with `prefix` (<bucket>/<path>) back to their
 * bucket, removed ones included while they are kept. Files that exist there
 * now are left alone (the upload refuses to overwrite).
 */
export async function restoreBackup({ supabaseUrl, serviceKey, r2, prefix: wanted, log = console.log, fetchImpl = fetch, backupPrefix = PREFIX }) {
  // An empty or bucket-only prefix would bring back every deleted account's files.
  if (!/^[^/_][^/]*\/[^/]+/.test(String(wanted || ''))) {
    throw new Error('--restore needs <bucket>/<folder or file>, e.g. documents/<user id>/');
  }
  const api = supabaseApi({ supabaseUrl, serviceKey, fetchImpl });
  if (!await api.reserve(0, 1)) throw new Error("over Survey's R2 share");
  const manifest = await readManifest(r2, { prefix: backupPrefix, fetchImpl });
  let restored = 0;
  let present = 0;
  let failed = 0;
  for (const key of Object.keys(manifest.objects).filter((k) => k.startsWith(wanted))) {
    if (!await api.reserve(0, 1)) throw new Error("over Survey's R2 share");
    const res = await r2Request(r2, 'GET', objectKey(backupPrefix, key), { fetchImpl });
    if (!res.ok || !res.body) { await res.body?.cancel(); failed += 1; continue; }
    const slash = key.indexOf('/');
    const up = await api.upload(key.slice(0, slash), key.slice(slash + 1), res.body, res.headers.get('content-type'), res.headers.get('content-length'));
    const text = await up.text();
    if (up.ok) restored += 1;
    else if (/duplicate|already exists/i.test(text)) present += 1;
    else failed += 1;
  }
  log(`[storage-backup] restored ${restored}; ${present} already there; ${failed} failed`);
  return { restored, present, failed };
}

/** For the weekly drill: the manifest is fresh and a few copies are really there at the right size. */
export async function checkBackup({ supabaseUrl, serviceKey, r2, maxAgeDays = 8, sample = 5, log = console.log, fetchImpl = fetch, prefix = PREFIX, now = new Date() }) {
  const api = supabaseApi({ supabaseUrl, serviceKey, fetchImpl });
  if (!await api.reserve(0, 1 + sample)) throw new Error("over Survey's R2 share");
  const manifest = await readManifest(r2, { prefix, fetchImpl });
  const entries = Object.entries(manifest.objects).filter(([, entry]) => !entry.removed_on);
  const age = manifest.updated_at ? (now - new Date(manifest.updated_at)) / 86_400_000 : Infinity;
  const problems = [];
  if (!manifest.updated_at) problems.push('no backup has run yet');
  else if (age > maxAgeDays) problems.push(`the newest backup is ${Math.floor(age)} days old`);
  const picks = [...entries].sort(() => Math.random() - 0.5).slice(0, sample);
  for (const [key, entry] of picks) {
    const head = await headObject(r2, objectKey(prefix, key), { fetchImpl });
    if (!head.exists) problems.push('a file the manifest lists is missing in R2');
    else if (head.size !== Number(entry.size)) problems.push('a file in R2 has the wrong size');
  }
  log(`[storage-backup] check: ${entries.length} files (${(storedBytes(manifest) / 1e6).toFixed(1)} MB), newest run ${manifest.updated_at ?? 'never'}, sampled ${picks.length}; ${problems.length ? problems.join('; ') : 'ok'}`);
  return { files: entries.length, problems };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const run = async () => {
    const r2 = backupR2Config(process.env);
    const options = { supabaseUrl: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY, r2 };
    if (args.includes('--check')) {
      const { problems } = await checkBackup(options);
      return problems.length ? 1 : 0;
    }
    const restoreAt = args.indexOf('--restore');
    const result = restoreAt >= 0
      ? await restoreBackup({ ...options, prefix: args[restoreAt + 1] || '' })
      : await runBackup({ ...options, dryRun: args.includes('--dry-run') });
    return result.failed ? 1 : 0;
  };
  run()
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error(`[storage-backup] ${err.message}`);
      process.exit(1);
    });
}
