// #2319: after the desktop app restarts, the reopened tab (or one opened with
// "Open existing") comes from the cloud row, with no disk path. The device
// remembers the file each document was linked to and the fingerprint Survey
// last read or wrote there, so Cmd/Ctrl+S keeps saving back, never overwrites
// another app's change, and says so plainly when the link can't come back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createLocalFileLink, isDiskPath, linkPickedFile, recallLocalFileLink, rememberLocalFileLink,
  sha256Hex, UNKNOWN_FILE_SHA,
} from '../src/services/localFileLink.js';

const enc = (s) => new TextEncoder().encode(s);
const PATH = '/Users/me/plan.pdf';
const U = 'user-1';

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
}

function fakeDesktop(initial) {
  const files = new Map([[PATH, enc(initial)]]);
  const listeners = new Set();
  const api = {
    writes: 0,
    readFile: async (p) => {
      if (!files.has(p)) { const e = new Error(`ENOENT: no such file, open '${p}'`); e.code = 'ENOENT'; throw e; }
      return Buffer.from(files.get(p));
    },
    writeFileAtomic: async (p, data) => { api.writes += 1; files.set(p, Uint8Array.from(data)); },
    startFileWatcher: async () => {},
    stopFileWatcher: async () => {},
    onFileChanged: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
  };
  return { api, files, otherApp: (text) => files.set(PATH, enc(text)) };
}

const text = (d) => new TextDecoder().decode(d.files.get(PATH));

test('disk paths and cloud paths are told apart', () => {
  assert.equal(isDiskPath('/Users/me/plan.pdf'), true);
  assert.equal(isDiskPath('C:\\Jobs\\plan.pdf'), true);
  assert.equal(isDiskPath('D:/Jobs/plan.pdf'), true);
  assert.equal(isDiskPath('\\\\server\\share\\plan.pdf'), true);
  assert.equal(isDiskPath('4f1c/7a2b.pdf'), false, 'a cloud storage path is never linked');
  assert.equal(isDiskPath(''), false);
  assert.equal(isDiskPath(null), false);
});

test('remember and recall a link per document; cloud paths are not kept', () => {
  const storage = memoryStorage();
  assert.equal(recallLocalFileLink('doc-1', { userId: U, storage }), null);
  rememberLocalFileLink('doc-1', { filePath: PATH, sha: 'abc' }, { userId: U, storage });
  assert.deepEqual(recallLocalFileLink('doc-1', { userId: U, storage }), { filePath: PATH, sha: 'abc' });
  rememberLocalFileLink('doc-2', { filePath: 'user/doc-2.pdf', sha: 'x' }, { userId: U, storage });
  assert.equal(recallLocalFileLink('doc-2', { userId: U, storage }), null);
  assert.equal(recallLocalFileLink('doc-1', { userId: U, storage: null }), null, 'no storage: nothing recalled, nothing thrown');
});

test('the store keeps the newest 200 links', () => {
  const storage = memoryStorage();
  const realNow = Date.now;
  try {
    for (let i = 0; i < 205; i += 1) {
      Date.now = () => 1000 + i;
      rememberLocalFileLink(`doc-${i}`, { filePath: `/f/${i}.pdf`, sha: String(i) }, { userId: U, storage });
    }
  } finally { Date.now = realNow; }
  assert.equal(recallLocalFileLink('doc-0', { userId: U, storage }), null);
  assert.equal(recallLocalFileLink('doc-4', { userId: U, storage }), null);
  assert.deepEqual(recallLocalFileLink('doc-5', { userId: U, storage }), { filePath: '/f/5.pdf', sha: '5' });
  assert.deepEqual(recallLocalFileLink('doc-204', { userId: U, storage }), { filePath: '/f/204.pdf', sha: '204' });
});

test('after a restart, Ctrl+S saves back to the same file', async () => {
  const d = fakeDesktop('v1');
  const storage = memoryStorage();
  // Before the restart: picked on disk, saved once.
  const before = createLocalFileLink({ api: d.api, filePath: PATH, watchId: 'w1' });
  await before.start();
  const first = await before.save(enc('v1+marks'));
  assert.equal(first.ok, true);
  rememberLocalFileLink('doc-1', { filePath: PATH, sha: first.sha }, { userId: U, storage });
  await before.stop();

  // After the restart: the tab only has the cloud row; the link comes back.
  const remembered = recallLocalFileLink('doc-1', { userId: U, storage });
  assert.equal(remembered.filePath, PATH);
  const told = [];
  const after = createLocalFileLink({ api: d.api, filePath: remembered.filePath, watchId: 'w2', onOutsideChange: (c) => told.push(c) });
  assert.equal(await after.start({ expectSha: remembered.sha }), first.sha);
  assert.deepEqual(told, [], 'Survey\'s own last write is not an outside change');
  const second = await after.save(enc('v1+marks+more'));
  assert.equal(second.ok, true);
  assert.equal(text(d), 'v1+marks+more');
});

test('a file changed in another app while Survey was closed is told at once and never overwritten', async () => {
  const d = fakeDesktop('v1+marks');
  const lastWritten = await sha256Hex(enc('v1+marks'));
  d.otherApp('edited elsewhere');
  const told = [];
  const link = createLocalFileLink({ api: d.api, filePath: PATH, watchId: 'w', onOutsideChange: (c) => told.push(c) });
  assert.equal(await link.start({ expectSha: lastWritten }), lastWritten);
  assert.equal(told.length, 1);
  assert.equal(told[0].kind, 'changed');
  assert.equal(new TextDecoder().decode(told[0].bytes), 'edited elsewhere');
  const out = await link.save(enc('v1+marks+more'));
  assert.deepEqual(out, { ok: false, reason: 'changed' });
  assert.equal(text(d), 'edited elsewhere');
  assert.equal(d.api.writes, 0);
});

test('Open existing on the same file keeps the fingerprint Survey last wrote', async () => {
  const storage = memoryStorage();
  const d = fakeDesktop('v1+marks');
  const lastWritten = await sha256Hex(enc('v1+marks'));
  rememberLocalFileLink('doc-1', { filePath: PATH, sha: lastWritten }, { userId: U, storage });
  linkPickedFile('doc-1', PATH, { userId: U, storage });
  const remembered = recallLocalFileLink('doc-1', { userId: U, storage });
  assert.equal(remembered.sha, lastWritten);
  const link = createLocalFileLink({ api: d.api, filePath: PATH, watchId: 'w' });
  await link.start({ expectSha: remembered.sha });
  assert.equal((await link.save(enc('v1+marks+more'))).ok, true);
});

test('Open existing on a file Survey never wrote: Save asks first instead of overwriting it', async () => {
  const storage = memoryStorage();
  const d = fakeDesktop('a different plan');
  linkPickedFile('doc-1', PATH, { userId: U, storage });
  const remembered = recallLocalFileLink('doc-1', { userId: U, storage });
  assert.deepEqual(remembered, { filePath: PATH, sha: UNKNOWN_FILE_SHA });
  const told = [];
  const link = createLocalFileLink({ api: d.api, filePath: PATH, watchId: 'w', onOutsideChange: (c) => told.push(c) });
  await link.start({ expectSha: remembered.sha });
  assert.equal(told.length, 1);
  assert.deepEqual(await link.save(enc('doc + marks')), { ok: false, reason: 'changed' });
  assert.equal(text(d), 'a different plan');
});

test('the same bytes under another name: the document links to the file it was picked from', async () => {
  const storage = memoryStorage();
  const d = fakeDesktop('v1');
  const sha = await sha256Hex(enc('v1'));
  rememberLocalFileLink('doc-1', { filePath: '/Users/me/old-place.pdf', sha: 'old' }, { userId: U, storage });
  linkPickedFile('doc-1', PATH, { userId: U, pickedSha: sha, storage });
  assert.deepEqual(recallLocalFileLink('doc-1', { userId: U, storage }), { filePath: PATH, sha });
  const link = createLocalFileLink({ api: d.api, filePath: PATH, watchId: 'w' });
  await link.start({ expectSha: sha });
  assert.equal((await link.save(enc('v1+marks'))).ok, true);
});

test('a remembered file that is gone after the restart cannot be linked', async () => {
  const d = fakeDesktop('v1');
  d.files.delete(PATH);
  const link = createLocalFileLink({ api: d.api, filePath: PATH, watchId: 'w' });
  await assert.rejects(link.start({ expectSha: 'abc' }), /no longer there/);
});

test('the viewer uses the remembered link and says plainly when it is lost (source pins)', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /const remembered = isDiskPath\(pdfFilePath\) \? null : recallLocalFileLink\(linkDocumentId, \{ userId: linkUserId \}\);/);
  assert.match(viewer, /link\.start\(\{ expectSha: remembered\?\.sha \|\| null \}\)/);
  assert.match(viewer, /This document is no longer linked to \$\{fileNameOf\(lost\.filePath\)\}, so nothing was written to it\./);
  assert.match(viewer, /label: 'Save a copy', onClick: \(\) => handleExportAnnotatedPDF\(\)/);
  assert.match(viewer, /rememberLocalFileLink\(linkDocumentId, \{ filePath: link\.filePath, sha: out\.sha \}, \{ userId: linkUserId \}\)/);
  const dashboard = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(dashboard, /if \(diskPath && isFeatureOn\('outside-edits'\)\) linkPickedFile\(decision\.doc\.id, diskPath, \{ userId: user\?\.id \}\);/);
  assert.match(dashboard, /linkPickedFile\(resolvedDoc\.id, filePath, \{ userId: user\?\.id, pickedSha: contentSha \}\)/);
});
