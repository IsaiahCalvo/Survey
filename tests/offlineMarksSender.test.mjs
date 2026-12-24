// Marks made with no connection must reach the server without their document
// being opened again: they used to stay on the device, unsent, while Home said
// "Synced". (Desktop app offline check, 2026-12-23.)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const stored = new Map();
globalThis.localStorage = {
  getItem: (k) => (stored.has(k) ? stored.get(k) : null),
  setItem: (k, v) => stored.set(k, String(v)),
  removeItem: (k) => stored.delete(k),
};
const {
  noteUnsentMarks, noteOfflineCopyOpen, forgetUnsentMarks, unsentDocuments, sendUnsentMarks,
} = await import('../src/services/offlineMarksSender.js');
const { bytesSha256, holdOfflineCopy, releaseOfflineCopy } = await import('../src/services/offlineDocuments.js');

const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
const sha = await bytesSha256(bytes);
const store = {
  list: async () => [{ id: 'd1', file_path: 'u/d1.pdf' }],
  pinnedPathEntry: (_a, path) => (path === 'u/d1.pdf' ? { documentId: 'd1', stamp: 'v7' } : null),
  readByPath: async (_a, path) => (path === 'u/d1.pdf' ? { bytes } : null),
};
// `rows`: what the server has; null = nothing answers.
const server = (rows) => ({
  from: () => ({ select: () => ({ eq: (_c, id) => ({ limit: () => (
    rows ? Promise.resolve({ data: rows[id] ? [{ id, locked_at: null, ...rows[id] }] : [] }) : new Promise(() => {})
  ) }) }) }),
});
const run = async (rows, result = true, stamp = null) => {
  const sent = [];
  await sendUnsentMarks({
    supabase: server(rows), actorId: 'u', store, timeoutMs: 20, fileStamp: async () => stamp,
    send: async ({ documentId }) => { sent.push(documentId); return result; },
  });
  return sent;
};

beforeEach(() => { stored.clear(); });

test('marks on a kept copy are sent once, when the server has that same file', async () => {
  await noteOfflineCopyOpen('u', 'd1', store);
  assert.deepEqual(await run(null), [], 'nothing answers: kept for later');
  assert.deepEqual(await run({ d1: { content_sha256: sha } }), ['d1']);
  assert.deepEqual(await run({ d1: { content_sha256: sha } }), [], 'once');
});

test('marks never go onto another file, a held copy, a locked or a missing document', async () => {
  await noteOfflineCopyOpen('u', 'd1', store);
  assert.deepEqual(await run({ d1: { content_sha256: 'f'.repeat(64) } }), []);
  assert.deepEqual(await run({ d1: { content_sha256: null } }), []);
  assert.deepEqual(await run({ d1: { content_sha256: sha, locked_at: '2026-12-01' } }), []);
  assert.deepEqual(await run({}), []);
  holdOfflineCopy('d1', sha);
  assert.deepEqual(await run({ d1: { content_sha256: sha } }), []);
  releaseOfflineCopy('d1');
  assert.deepEqual(await run({ d1: { content_sha256: sha } }), ['d1'], 'still noted');
});

test('a document with no hash on the server is told by its file version', async () => {
  const rows = { d1: { content_sha256: null, file_path: 'u/d1.pdf' } };
  await noteOfflineCopyOpen('u', 'd1', store);
  assert.deepEqual(await run(rows, true, 'v8'), []);
  assert.deepEqual(await run({ d1: { ...rows.d1, file_path: 'u/new.pdf' } }, true, 'v7'), []);
  assert.deepEqual(await run(rows, true, 'v7'), ['d1']);
});

test('edits cut off by a lost connection are sent too, and a failed send stays noted', async () => {
  noteUnsentMarks('u', 'd2');
  assert.deepEqual(await run({ d2: { content_sha256: null } }, false), ['d2']);
  assert.deepEqual(Object.keys(unsentDocuments('u')), ['d2']);
  assert.deepEqual(unsentDocuments('other'), {});
  forgetUnsentMarks('u', 'd2');
  assert.deepEqual(await run({ d2: {} }), []);
});

test('the viewer notes unsent marks and the app shell sends them', () => {
  const hook = readFileSync(new URL('../src/hooks/useAnnotationDoc.js', import.meta.url), 'utf8');
  assert.match(hook, /noteOfflineCopyOpen\(userId, documentId,/);
  assert.match(hook, /if \(unsent\) noteUnsentMarks\(userId, documentId\)/);
  const shell = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  assert.match(shell, /startOfflineSending\(\{\s*client: supabase, userId: signedInUserId/);
  const start = readFileSync(new URL('../src/services/offlineLibraryStart.js', import.meta.url), 'utf8');
  // The document made offline goes first, then the marks on it.
  assert.ok(start.indexOf('sendOfflineLibrary(env)') < start.indexOf('sendUnsentMarks({ supabase: client, actorId: userId, fileStamp'));
  assert.match(start, /addEventListener\('online', run\)/);
});
