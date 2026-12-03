/* #1997: a kept PDF opened fully offline (the device says it has no network)
   opens unverified, with the copy's own SHA-256. On reconnect the marks join
   the server only once it shows that very file, so a newer file saved
   elsewhere (sheets swapped, same path) keeps them on the device instead of
   landing on the wrong sheet. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import {
  createOfflineDocuments,
  readPdfWithOfflineCopy,
  openedFromUnverifiedCopy,
  unverifiedCopySha,
} from '../src/services/offlineDocuments.js';

const ROW = { id: 'doc-7', name: 'A-201.pdf', file_path: 'user-a/doc-7.pdf', page_count: 2, project_id: null };
const bytes = (n, fill = 5) => { const b = new Uint8Array(n); b.set([0x25, 0x50, 0x44, 0x46]); b.fill(fill, 4); return b; };
const store = () => createOfflineDocuments({ indexedDb: new IDBFactory(), timeoutMs: 2000 });
const refusal = (error) => [401, 403, 404].includes(Number(error?.status));

test('a fully offline open is unverified and keeps the copy\'s hash', async () => {
  const s = store();
  const kept = bytes(256);
  await s.pin({ actorId: 'a', row: ROW, bytes: kept });
  let told = null;
  const blob = await readPdfWithOfflineCopy({
    store: s, actorId: 'a', path: ROW.file_path, refusal,
    navigatorRef: { onLine: false },
    currentSha: async () => { throw new Error('must not ask'); },
    read: async () => { throw new Error('must not read'); },
    onOfflineCopy: (info) => { told = info; },
  });
  assert.equal(blob.size, 256);
  assert.deepEqual(told, { path: ROW.file_path, documentId: 'doc-7', unverified: true });
  assert.equal(openedFromUnverifiedCopy('doc-7'), true);
  assert.equal(unverifiedCopySha('doc-7'), createHash('sha256').update(kept).digest('hex'));

  // Back online and read from the server: no longer unverified.
  await readPdfWithOfflineCopy({ store: s, actorId: 'a', path: ROW.file_path, refusal, read: async () => new Blob([kept]) });
  assert.equal(openedFromUnverifiedCopy('doc-7'), false);
});

test('reconnect asks the server for its file before any mark is sent', () => {
  // useAnnotationDoc: an unverified copy goes through tryServerAgain, whose
  // verdict compares the server's content_sha256 with this hash and stays on
  // the device copy when they differ.
  const hook = readFileSync(new URL('../src/hooks/useAnnotationDoc.js', import.meta.url), 'utf8');
  assert.match(hook, /if \(openedFromUnverifiedCopy\(documentId\)\) tryServerAgain\(\);/);
  assert.match(hook, /return answer\.sha === String\(mine\)\.toLowerCase\(\) \? 'ok' : 'stale';/);
});

// Tester proof (PR 2004): the network is up but the server is out of reach.
// The file read fails and supabase-js resolves { error }, so the version
// check answers null at once (no timeout). Nobody vouched for the copy, so it
// must still open unverified.
test('#1997: a fast "no answer" from the version check also opens the copy unverified', async () => {
  const { IDBFactory } = await import('fake-indexeddb');
  const { createOfflineDocuments, readPdfWithOfflineCopy, openedFromUnverifiedCopy } = await import('../src/services/offlineDocuments.js');
  const row = { id: 'doc-no-route', name: 'A-201.pdf', file_path: 'user-a/doc-no-route.pdf', page_count: 2, project_id: null };
  const bytes = new Uint8Array(256); bytes.set([0x25, 0x50, 0x44, 0x46]); bytes.fill(5, 4);
  const store = createOfflineDocuments({ indexedDb: new IDBFactory(), timeoutMs: 2000 });
  await store.pin({ actorId: 'a', row, bytes });
  let told = null;
  await readPdfWithOfflineCopy({
    store, actorId: 'a', path: row.file_path, refusal: () => false,
    navigatorRef: { onLine: true },
    currentSha: async () => null,
    read: async () => { throw new TypeError('Failed to fetch'); },
    onOfflineCopy: (info) => { told = info; },
  });
  assert.equal(openedFromUnverifiedCopy(row.id), true);
  assert.equal(told?.unverified, true);
});

// Codex recheck (PR 2004): after the server showed another file, a close and
// reopen must not lay the offline marks on the new file's sheets. The kept
// copy is held across reopens until the server shows that same file again.
test('#1997: a held copy keeps opening on reopen, and the new file is not read', async () => {
  const { IDBFactory } = await import('fake-indexeddb');
  const { createOfflineDocuments, readPdfWithOfflineCopy, openedFromUnverifiedCopy, holdOfflineCopy, heldOfflineCopy, releaseOfflineCopy } = await import('../src/services/offlineDocuments.js');
  const row = { id: 'doc-held', name: 'A-301.pdf', file_path: 'user-a/doc-held.pdf', page_count: 2, project_id: null };
  const bytes = new Uint8Array(300); bytes.set([0x25, 0x50, 0x44, 0x46]); bytes.fill(7, 4);
  const store = createOfflineDocuments({ indexedDb: new IDBFactory(), timeoutMs: 2000 });
  await store.pin({ actorId: 'a', row, bytes });
  holdOfflineCopy(row.id, 'abc');
  assert.equal(heldOfflineCopy(row.id), true);
  let readCalls = 0;
  const open = () => readPdfWithOfflineCopy({
    store, actorId: 'a', path: row.file_path, refusal: () => false,
    navigatorRef: { onLine: true },
    currentSha: async () => 'f'.repeat(64),
    read: async () => { readCalls += 1; return new Blob([new Uint8Array(10)]); },
  });
  const held = await open();
  assert.equal(held.size, 300, 'the kept copy the marks were drawn on opens');
  assert.equal(readCalls, 0, 'the new file is not read while the copy is held');
  assert.equal(openedFromUnverifiedCopy(row.id), true, 'it opens unverified, so the reconnect check runs again');
  releaseOfflineCopy(row.id);
  assert.equal(heldOfflineCopy(row.id), false);
  const fresh = await open();
  assert.equal(fresh.size, 10);
  assert.equal(readCalls, 1);
});

test('#1997: the reconnect holds the copy on a mismatch and releases it only on a match', () => {
  const src = readFileSync(new URL('../src/hooks/useAnnotationDoc.js', import.meta.url), 'utf8');
  const notOk = src.slice(src.indexOf("if (verdict !== 'ok') {"), src.indexOf('return reopenOnline();'));
  assert.match(notOk, /holdOfflineCopy\(documentId, unverifiedCopySha\(documentId\)\)/);
  const reopen = src.slice(src.indexOf('const reopenOnline = () => {'), src.indexOf('setOpenRetryTick', src.indexOf('const reopenOnline = () => {')));
  assert.match(reopen, /releaseOfflineCopy\(documentId\)/);
  assert.match(src, /openedFromUnverifiedCopy\(documentId\) \|\| heldOfflineCopy\(documentId\)/);
});
