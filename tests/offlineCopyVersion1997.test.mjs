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
