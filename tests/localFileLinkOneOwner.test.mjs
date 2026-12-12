// #2325: after "Upload as new version", the v2 tab links to the same file the
// v1 tab was watching. Saving v2 must not show "changed in another app" from
// v1's watcher: one file is watched by one open document, and a new link
// takes the file from the old one, now and after a restart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  claimTakesFileFrom, createLocalFileLink, recallLocalFileLink, rememberLocalFileLink,
} from '../src/services/localFileLink.js';

const enc = (s) => new TextEncoder().encode(s);
const PATH = '/Users/me/plan.pdf';
const U = 'user-1';

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

test('a claim takes the file from another tab linked to the same file, never from its own', () => {
  const v1 = { filePath: PATH, documentId: 'doc-v1', tabId: 'tab-1' };
  assert.equal(claimTakesFileFrom({ filePath: PATH, documentId: 'doc-v2', tabId: 'tab-2' }, v1), true);
  assert.equal(claimTakesFileFrom({ filePath: PATH, documentId: 'doc-v1', tabId: 'tab-1' }, v1), false, 'its own claim');
  assert.equal(claimTakesFileFrom({ filePath: PATH, documentId: 'doc-v1', tabId: 'tab-9' }, v1), false, 'the same document');
  assert.equal(claimTakesFileFrom({ filePath: PATH, documentId: null, tabId: 'tab-1' }, v1), false, 'the same tab');
  assert.equal(claimTakesFileFrom({ filePath: '/Users/me/other.pdf', documentId: 'doc-v2', tabId: 'tab-2' }, v1), false);
  assert.equal(claimTakesFileFrom(null, v1), false);
  assert.equal(claimTakesFileFrom({ filePath: PATH, documentId: 'doc-v2' }, { filePath: 'user/doc.pdf' }), false);
});

test('remembering a new version unlinks the old one, so a restart does not relink it', () => {
  const storage = memoryStorage();
  rememberLocalFileLink('doc-v1', { filePath: PATH, sha: 'a' }, { userId: U, storage });
  rememberLocalFileLink('doc-other', { filePath: '/Users/me/other.pdf', sha: 'b' }, { userId: U, storage });
  rememberLocalFileLink('doc-v2', { filePath: PATH, sha: 'c' }, { userId: U, storage });
  assert.equal(recallLocalFileLink('doc-v1', { userId: U, storage }), null);
  assert.deepEqual(recallLocalFileLink('doc-v2', { userId: U, storage }), { filePath: PATH, sha: 'c' });
  assert.deepEqual(recallLocalFileLink('doc-other', { userId: U, storage }), { filePath: '/Users/me/other.pdf', sha: 'b' });
});

test('once v1 lets go, v2\'s save is not told to anyone as an outside change', async () => {
  const files = new Map([[PATH, enc('v2 base')]]);
  const listeners = new Set();
  const api = {
    readFile: async (p) => Buffer.from(files.get(p)),
    writeFileAtomic: async (p, data) => { files.set(p, Uint8Array.from(data)); },
    startFileWatcher: async () => {},
    stopFileWatcher: async () => {},
    onFileChanged: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
  };
  const fire = async () => { for (const cb of [...listeners]) await cb({ watchId: 'w1', event: 'change' }); for (const cb of [...listeners]) await cb({ watchId: 'w2', event: 'change' }); };
  const told = [];
  // v1 still knows the file from before the other app changed it.
  const v1 = createLocalFileLink({ api, filePath: PATH, watchId: 'w1', onOutsideChange: (c) => told.push(['v1', c.kind]) });
  await v1.start({ expectSha: 'what-v1-last-wrote' });
  told.length = 0; // v1 was already told about the other app's change
  const v2 = createLocalFileLink({ api, filePath: PATH, watchId: 'w2', onOutsideChange: (c) => told.push(['v2', c.kind]) });
  await v2.start();
  // v2's link claims the file: v1 stops watching.
  await v1.stop();
  assert.equal((await v2.save(enc('v2 + marks'))).ok, true);
  await fire();
  assert.deepEqual(told, []);
});

test('the viewer announces its link and lets go when another tab claims the file (source pins)', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /announceLocalFileClaim\(\{ filePath: linkPath, documentId: linkDocumentId, tabId \}\)/);
  assert.match(viewer, /window\.addEventListener\(LOCAL_FILE_LINK_CLAIMED_EVENT, onClaimed\)/);
  assert.match(viewer, /window\.removeEventListener\(LOCAL_FILE_LINK_CLAIMED_EVENT, onClaimed\)/);
  const handler = viewer.slice(viewer.indexOf('const onClaimed = (event) =>'), viewer.indexOf('window.addEventListener(LOCAL_FILE_LINK_CLAIMED_EVENT'));
  assert.match(handler, /claimTakesFileFrom\(event\?\.detail, \{ filePath: linkPath, documentId: linkDocumentId, tabId \}\)/);
  assert.match(handler, /link\.stop\(\)/);
  assert.match(handler, /dismissToast\(toastId\)/);
  assert.match(handler, /localFileLinkLostRef\.current = \{ filePath: linkPath \}/);
});
