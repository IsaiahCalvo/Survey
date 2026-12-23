// Wi-Fi up, nothing answers (jobsite, hotel): the browser says "online" and a
// storage read never ends, so a document kept on this device sat on
// "Opening…" for over a minute (desktop offline check, 2026-12-23).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readUnlessServerGone, SERVER_UNREACHABLE } from '../src/utils/serverReachable.js';
import { readPdfWithOfflineCopy, openedFromUnverifiedCopy } from '../src/services/offlineDocuments.js';

const never = () => new Promise(() => {});

test('a read that hangs with no server fails as a lost connection; a slow one is left alone', async () => {
  const asked = [];
  await assert.rejects(
    readUnlessServerGone(never, { check: async (ms) => { asked.push(ms); return false; }, checksMs: [1, 2] }),
    (error) => error.code === SERVER_UNREACHABLE && /failed to fetch/i.test(error.message),
  );
  assert.deepEqual(asked, [1, 2]);
  const slow = () => new Promise((resolve) => { setTimeout(() => resolve('pdf'), 30); });
  assert.equal(await readUnlessServerGone(slow, { check: async () => true }), 'pdf');
  await assert.rejects(readUnlessServerGone(async () => { throw new Error('no access'); }, { check: never }), /no access/);
});

test('the kept copy opens, unverified, so its marks wait for the server', async () => {
  const store = {
    isDisabled: false, load: async () => {},
    pinnedPathEntry: () => ({ documentId: 'dead-1', path: 'a.pdf' }),
    readByPath: async () => ({ bytes: new Uint8Array([1, 2, 3]).buffer, documentId: 'dead-1' }),
  };
  const blob = await readPdfWithOfflineCopy({
    store, actorId: 'u', path: 'a.pdf', navigatorRef: { onLine: true }, currentSha: never,
    read: () => readUnlessServerGone(never, { check: async () => false, checksMs: [1] }),
  });
  assert.equal(blob.size, 3);
  assert.equal(openedFromUnverifiedCopy('dead-1'), true);
});
