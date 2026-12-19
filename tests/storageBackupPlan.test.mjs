// The weekly storage backup into Cloudflare R2 (scripts/storage-backup.mjs,
// KAL-944): only new or changed files are downloaded from Supabase, removed
// ones are kept 30 days, the R2 share is reserved first, and missing R2
// secrets fail the run instead of falling back to Supabase. Fakes stand in for
// Supabase and R2, so no network and no node_modules.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BACKUP_BUCKET, LEDGER_PATH, PREFIX, backupR2Config, checkBackup, planBackup, restoreBackup, runBackup, sameVersion,
} from '../scripts/storage-backup.mjs';

const today = new Date('2026-12-20T09:00:00Z');
const src = (bucket, name, size, etag, updated_at = '2026-12-01T00:00:00Z') => ({ bucket, name, size, etag, updated_at });

test('plan: copies new and changed files, skips ones whose size and eTag match the manifest', () => {
  const manifest = { objects: {
    'documents/u1/a.pdf': { size: 10, etag: 'aaa' },
    'documents/u1/b.pdf': { size: 20, etag: 'bbb' },
    'documents/u1/d.pdf': { size: 6, etag: 'ddd' },
  } };
  const plan = planBackup([
    src('documents', 'u1/a.pdf', 10, '"aaa"'), // same (quotes do not matter)
    src('documents', 'u1/b.pdf', 20, 'bbb-2'), // same size, new eTag
    src('documents', 'u1/d.pdf', 7, 'ddd'), // new size
    src('survey-media', 'd1/m/c.jpg', 5, 'ccc'), // new
  ], manifest, today);
  assert.deepEqual(plan.copy.map((c) => [c.key, c.oldSize]), [
    ['documents/u1/b.pdf', 20], ['documents/u1/d.pdf', 6], ['survey-media/d1/m/c.jpg', 0],
  ]);
  assert.equal(plan.unchanged, 1);
});

test('plan: app-public, the old storage-backup bucket and folder placeholders are never backed up', () => {
  const plan = planBackup([
    src('app-public', 'desktop/v0.1.49/survey-Setup-0.1.49.exe', 471248625, 'x'),
    src('storage-backup', 'documents/u1/a.pdf', 10, 'y'),
    src('documents', 'u1/.emptyFolderPlaceholder', 0, 'z'),
  ], { objects: {} }, today);
  assert.deepEqual(plan.copy, []);
});

test('plan: removed files are marked, kept 30 days, then purged; a file that comes back is revived without a download', () => {
  const plan = planBackup([src('documents', 'u1/back.pdf', 3, 'k')], { objects: {
    'documents/u1/gone.pdf': { size: 1, etag: 'g' },
    'documents/u1/old.pdf': { size: 1, etag: 'o', removed_on: '2026-11-21' },
    'documents/u1/older.pdf': { size: 1, etag: 'o', removed_on: '2026-11-19' },
    'documents/u1/back.pdf': { size: 3, etag: 'k', removed_on: '2026-12-01' },
  } }, today);
  assert.deepEqual(plan.retire, ['documents/u1/gone.pdf']);
  assert.deepEqual(plan.purge, ['documents/u1/older.pdf']);
  assert.deepEqual(plan.revive, ['documents/u1/back.pdf']);
  assert.deepEqual(plan.copy, []);
});

test('same version: size first, then eTag, then change time when an eTag is missing', () => {
  assert.equal(sameVersion({ size: 1, etag: 'a' }, { size: 2, etag: 'a' }), false);
  assert.equal(sameVersion({ size: 1, etag: 'W/"a"' }, { size: 1, etag: 'a' }), true);
  assert.equal(sameVersion({ size: 1, updated_at: '2026-12-02T00:00:00Z' }, { size: 1, etag: 'a', updated_at: '2026-12-01T00:00:00Z' }), true);
  assert.equal(sameVersion({ size: 1, updated_at: '2026-11-30T00:00:00Z' }, { size: 1, etag: null, updated_at: '2026-12-01T00:00:00Z' }), false);
  assert.equal(sameVersion(undefined, { size: 1 }), false);
});

test('missing R2 secrets fail loudly and are named; the bucket defaults to suite-backups, never the PDF mirror', () => {
  assert.throws(() => backupR2Config({}), /missing R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY.*never writes into Supabase/);
  assert.throws(() => backupR2Config({ R2_ENDPOINT: 'https://x.r2.cloudflarestorage.com', R2_ACCESS_KEY_ID: 'k' }), /missing R2_SECRET_ACCESS_KEY\./);
  const env = { R2_ENDPOINT: 'https://x.r2.cloudflarestorage.com', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's', R2_BUCKET: 'survey-pdfs' };
  assert.equal(backupR2Config(env).bucket, DEFAULT_BACKUP_BUCKET);
  assert.equal(backupR2Config({ ...env, R2_BACKUP_BUCKET: 'other-backups' }).bucket, 'other-backups');
});

// ---- fakes -------------------------------------------------------------

const R2 = { endpoint: 'https://r2.test', serverEndpoint: 'https://r2.test', bucket: 'suite-backups', accessKeyId: 'k', secretAccessKey: 's', region: 'auto' };
const SUPABASE = 'https://sb.test';
const text = (bytes) => new TextDecoder().decode(bytes);

async function bodyBytes(body) {
  if (body == null) return new Uint8Array(0);
  if (typeof body === 'string') return new TextEncoder().encode(body);
  if (body instanceof Uint8Array) return body;
  return new Uint8Array(await new Response(body).arrayBuffer());
}

function world({ maxBytes = 1e12 } = {}) {
  const stored = new Map(); // "<bucket>/<path>" -> { bytes, etag }
  const r2 = new Map(); // key -> bytes
  const ledger = { bytes: new Map(), a: 0, b: 0 };
  const downloads = [];
  const supabaseWrites = [];
  let n = 0;
  const put = (key, body) => stored.set(key, { bytes: new TextEncoder().encode(body), etag: `e${++n}` });
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method || 'GET';
    if (url.origin === R2.endpoint) {
      const key = decodeURIComponent(url.pathname.slice(`/${R2.bucket}/`.length));
      if (method === 'PUT') { r2.set(key, await bodyBytes(init.body)); return new Response('', { status: 200, headers: { etag: '"r2"' } }); }
      if (method === 'DELETE') { r2.delete(key); return new Response(null, { status: 204 }); }
      if (!r2.has(key)) return new Response('NoSuchKey', { status: 404 });
      const bytes = r2.get(key);
      return new Response(method === 'HEAD' ? null : bytes, { status: 200, headers: { 'content-length': String(bytes.length), 'content-type': 'application/octet-stream' } });
    }
    assert.equal(url.origin, SUPABASE);
    if (url.pathname === '/storage/v1/bucket') {
      return Response.json([...new Set([...stored.keys()].map((k) => k.split('/')[0]).concat('app-public', 'storage-backup'))].map((id) => ({ id })));
    }
    if (url.pathname.startsWith('/storage/v1/object/list/')) {
      const bucket = decodeURIComponent(url.pathname.split('/').pop());
      const { prefix } = JSON.parse(init.body);
      assert.ok(!['app-public', 'storage-backup'].includes(bucket), 'skipped buckets are not even listed');
      const level = new Map();
      for (const [key, file] of stored) {
        if (!key.startsWith(`${bucket}/`)) continue;
        const rest = key.slice(bucket.length + 1);
        if (prefix && !rest.startsWith(`${prefix}/`)) continue;
        const tail = prefix ? rest.slice(prefix.length + 1) : rest;
        const [head, ...more] = tail.split('/');
        level.set(head, more.length ? { name: head, id: null }
          : { name: head, id: head, updated_at: '2026-12-01T00:00:00Z', metadata: { size: file.bytes.length, eTag: `"${file.etag}"` } });
      }
      return Response.json([...level.values()]);
    }
    if (url.pathname.startsWith('/storage/v1/object/authenticated/')) {
      const key = decodeURIComponent(url.pathname.slice('/storage/v1/object/authenticated/'.length));
      downloads.push(key);
      const file = stored.get(key);
      if (!file) return new Response('{"error":"not_found"}', { status: 400 });
      return new Response(file.bytes, { headers: { etag: `"${file.etag}"`, 'content-type': 'application/pdf' } });
    }
    if (url.pathname.startsWith('/storage/v1/object/') && method === 'POST') {
      const key = decodeURIComponent(url.pathname.slice('/storage/v1/object/'.length));
      supabaseWrites.push(key);
      if (stored.has(key)) return new Response('{"error":"Duplicate","message":"The resource already exists"}', { status: 409 });
      stored.set(key, { bytes: await bodyBytes(init.body), etag: `e${++n}` });
      return Response.json({ Key: key });
    }
    if (url.pathname === '/rest/v1/rpc/r2_reserve') {
      const { p_class_a: a, p_class_b: b, p_path: path, p_bytes: bytes } = JSON.parse(init.body);
      if (path) {
        const others = [...ledger.bytes].filter(([p]) => p !== path).reduce((s, [, v]) => s + v, 0);
        if (others + bytes > maxBytes) return Response.json(false);
        ledger.bytes.set(path, bytes);
      }
      ledger.a += a; ledger.b += b;
      return Response.json(true);
    }
    throw new Error(`unexpected ${method} ${url}`);
  };
  const options = { supabaseUrl: SUPABASE, serviceKey: 'service', r2: R2, fetchImpl, log: () => {} };
  return { stored, r2, ledger, downloads, supabaseWrites, put, options };
}

test('run: the first run copies everything, the next downloads nothing, a change downloads only that file', async () => {
  const w = world();
  w.put('documents/u1/a.pdf', 'one');
  w.put('documents/u1/deep/b.pdf', 'two two');
  w.put('survey-media/d1/c.jpg', 'jpg');
  w.put('app-public/desktop/latest.yml', 'feed');
  w.put('storage-backup/documents/u1/a.pdf', 'old copy');

  const first = await runBackup({ ...w.options, today });
  assert.equal(first.copied, 3);
  assert.equal(first.failed, 0);
  assert.deepEqual(w.downloads.sort(), ['documents/u1/a.pdf', 'documents/u1/deep/b.pdf', 'survey-media/d1/c.jpg']);
  assert.equal(text(w.r2.get(`${PREFIX}objects/documents/u1/deep/b.pdf`)), 'two two');
  const manifest = JSON.parse(text(w.r2.get(`${PREFIX}manifest.json`)));
  assert.equal(Object.keys(manifest.objects).length, 3);
  assert.equal(w.ledger.bytes.get(LEDGER_PATH), 3 + 7 + 3, 'the backup bytes are on the R2 ledger');
  assert.ok(w.ledger.a > 0 && w.ledger.b > 0, 'R2 operations are reserved');

  w.downloads.length = 0;
  const second = await runBackup({ ...w.options, today });
  assert.equal(second.copied, 0);
  assert.equal(second.unchanged, 3);
  assert.deepEqual(w.downloads, [], 'nothing unchanged is downloaded again');

  w.put('documents/u1/a.pdf', 'one, edited');
  const third = await runBackup({ ...w.options, today });
  assert.equal(third.copied, 1);
  assert.deepEqual(w.downloads, ['documents/u1/a.pdf']);
  assert.equal(text(w.r2.get(`${PREFIX}objects/documents/u1/a.pdf`)), 'one, edited');
  assert.equal(w.ledger.bytes.get(LEDGER_PATH), 11 + 7 + 3);
  assert.deepEqual(w.supabaseWrites, [], 'the backup never writes into Supabase');
});

test('run: a removed file stays 30 days, can be restored, then is deleted from R2', async () => {
  const w = world();
  w.put('documents/u1/a.pdf', 'keep me');
  await runBackup({ ...w.options, today });
  w.stored.delete('documents/u1/a.pdf');
  await runBackup({ ...w.options, today });
  assert.ok(w.r2.has(`${PREFIX}objects/documents/u1/a.pdf`), 'kept while removed');

  for (const prefix of ['', 'documents', 'documents/', '_removed/x']) {
    await assert.rejects(restoreBackup({ ...w.options, prefix }), /--restore needs/);
  }
  const restored = await restoreBackup({ ...w.options, prefix: 'documents/u1/' });
  assert.deepEqual([restored.restored, restored.present], [1, 0]);
  assert.equal(text(w.stored.get('documents/u1/a.pdf').bytes), 'keep me');
  assert.equal((await restoreBackup({ ...w.options, prefix: 'documents/u1/' })).present, 1, 'files there now are left alone');

  w.stored.delete('documents/u1/a.pdf');
  await runBackup({ ...w.options, today: new Date(today.getTime() + 29 * 86_400_000) });
  assert.ok(w.r2.has(`${PREFIX}objects/documents/u1/a.pdf`));
  await runBackup({ ...w.options, today: new Date(today.getTime() + 31 * 86_400_000) });
  assert.equal(w.r2.has(`${PREFIX}objects/documents/u1/a.pdf`), false, 'purged after 30 days');
  assert.equal(w.ledger.bytes.get(LEDGER_PATH), 0);
});

test("run: past Survey's R2 share it stops, fails and keeps what it copied", async () => {
  const w = world({ maxBytes: 5 });
  w.put('documents/u1/a.pdf', 'abc');
  w.put('documents/u1/b.pdf', 'defgh');
  await assert.rejects(runBackup({ ...w.options, today, concurrency: 1 }), /R2 share/);
  const manifest = JSON.parse(text(w.r2.get(`${PREFIX}manifest.json`)));
  assert.deepEqual(Object.keys(manifest.objects), ['documents/u1/a.pdf']);
});

test('dry run downloads and writes nothing; check reports a stale or missing backup', async () => {
  const w = world();
  w.put('documents/u1/a.pdf', 'x');
  const dry = await runBackup({ ...w.options, today, dryRun: true });
  assert.equal(dry.copy.length, 1);
  assert.deepEqual(w.downloads, []);
  assert.equal(w.r2.size, 0);
  assert.match((await checkBackup({ ...w.options })).problems.join(), /no backup has run yet/);
  await runBackup({ ...w.options, today });
  assert.deepEqual((await checkBackup({ ...w.options })).problems, []);
  const later = new Date(Date.now() + 9 * 86_400_000);
  assert.match((await checkBackup({ ...w.options, now: later })).problems.join(), /9 days old/);
  w.r2.delete(`${PREFIX}objects/documents/u1/a.pdf`);
  assert.match((await checkBackup({ ...w.options })).problems.join(), /missing in R2/);
});
