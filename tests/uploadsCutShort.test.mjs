// A page closed while a new PDF was going up left an empty document in the list (KAL-1053).
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';

const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
const held = new Set();
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: {
  request: async (name, work) => { held.add(name); try { return await work(); } finally { held.delete(name); } },
  query: async () => ({ held: [...held].map((name) => ({ name })) }),
} } });
const { holdUploadWhileSending, sendingDocumentByPath, takeOverCutUploads } = await import('../src/services/uploadsCutShort.js');
// The same file as another page of the browser has it.
const otherPage = await import('../src/services/uploadsCutShort.js?other-page');
const { readWaiting, queueNewProject } = await import('../src/services/offlineLibrary.js');

const store = () => {
  const bytes = new Map();
  return { bytes, put: async (_u, id, b) => { bytes.set(id, b); }, read: async (_u, id) => bytes.get(id) ?? null, remove: async (_u, id) => { bytes.delete(id); } };
};
const pdf = { userId: 'u', id: 'd1', name: 'A.pdf', bytes: new Uint8Array([1, 2, 3]), sha: 's', pageCount: 2, projectId: 'p' };
const settle = () => new Promise((resolve) => { setTimeout(resolve, 5); });
beforeEach(() => { kept.clear(); held.clear(); });

test('while the page sends it, nobody else takes it; at the end nothing is left', async () => {
  const files = store();
  const hold = holdUploadWhileSending({ ...pdf, files });
  await settle();
  assert.equal(files.bytes.has('d1'), true);
  assert.equal(await otherPage.takeOverCutUploads('u', { files }), 0);
  assert.equal(sendingDocumentByPath('u', 'u/d1.pdf')?.name, 'A.pdf', 'it can be opened from this device meanwhile');
  await hold.end();
  assert.equal(files.bytes.size, 0);
  assert.equal(await otherPage.takeOverCutUploads('u', { files }), 0);
  assert.equal(kept.size, 0);
});

test('its page closed in the middle: the next open puts it in the queue with its row', async () => {
  const files = store();
  holdUploadWhileSending({ ...pdf, id: 'd2', files });
  await settle();
  held.clear(); // the browser lets go of the locks of a closed page
  assert.equal(await otherPage.takeOverCutUploads('u', { files }), 1);
  assert.deepEqual(readWaiting('u').documents.d2.row.file_path, 'u/d2.pdf');
  assert.equal(readWaiting('u').documents.d2.row.project_id, 'p');
  assert.equal(readWaiting('u').documents.d2.attempted, undefined, 'its bytes are sent even when the row is there');
  assert.equal(files.bytes.has('d2'), true);
  assert.equal(await otherPage.takeOverCutUploads('u', { files }), 0);
});

test('a document the offline queue took on keeps its bytes when the upload ends', async () => {
  const files = store();
  const hold = holdUploadWhileSending({ ...pdf, id: 'd3', files });
  queueNewProject('u', { documents: [{ id: 'd3', name: 'A.pdf', file_path: 'u/d3.pdf' }] });
  await hold.end();
  assert.equal(files.bytes.has('d3'), true);
});

test('closed before the bytes were on the device: the note goes, nothing is queued', async () => {
  const files = { ...store(), put: async () => { throw new Error('no room'); } };
  holdUploadWhileSending({ ...pdf, id: 'd4', files });
  await settle();
  held.clear();
  assert.equal(await otherPage.takeOverCutUploads('u', { files }), 0);
  assert.equal(readWaiting('u').documents.d4, undefined);
  assert.equal(kept.size, 0);
});

test('each of the three ways a PDF goes up holds it, and lets go', () => {
  const dashboard = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.equal(dashboard.match(/holdUpload\(\{/g).length, 3);
  assert.ok(dashboard.match(/held\??\.end\(\)/g).length >= 7);
});
