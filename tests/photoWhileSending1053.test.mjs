// KAL-1053: a photo, recording or signature still on its way when the app
// closes. It was only in the page, so it was lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';

const ID = '11111111-2222-4333-8444-555555555555';
// The browser's locks: held until the work ends, or the page does.
const held = new Map();
const locks = {
  request: (name, work) => { const run = Promise.resolve().then(() => { held.set(name, true); return work(); }).finally(() => held.delete(name)); return run; },
  query: async () => ({ held: [...held.keys()].map((name) => ({ name })) }),
};
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, locks }, configurable: true });
const tab = (name) => import(`../src/services/surveyMediaUploadQueue.js?tab=${name}`);
const [a, b] = [await tab('a'), await tab('b')];
const photo = () => new Blob(['x'], { type: 'image/png' });
const args = () => ({ documentId: ID, markerId: 'm', file: photo(), kind: 'photo' });
const settle = () => new Promise((done) => { setTimeout(done, 30); });

test('a file being sent does not count as waiting, in its own tab or another', async () => {
  const copy = a.holdSurveyMediaWhileSending(args());
  await settle();
  assert.deepEqual(await a.listQueuedSurveyMedia(ID), []);
  assert.deepEqual(await b.listQueuedSurveyMedia(ID), []);
  assert.equal((await b.listQueuedDocuments()).size, 0);
  await copy.sent();
  held.clear();
  assert.deepEqual(await b.listQueuedSurveyMedia(ID), [], 'its copy is gone');
});

test('the page ends in the middle: the next open finds the file, under the same id', async () => {
  const copy = a.holdSurveyMediaWhileSending(args());
  await settle();
  held.clear(); // the page is gone, and its lock with it
  const [row] = await b.listQueuedSurveyMedia(ID);
  assert.equal(row.mediaId, copy.mediaId);
  assert.equal(await row.blob.text(), 'x');
  await b.removeQueuedSurveyMedia(row);
});

test('no signal: the copy waits, and a refused or sent file leaves nothing', async () => {
  const copy = a.holdSurveyMediaWhileSending(args());
  const kept = await copy.wait();
  assert.equal(kept.onDevice, true);
  const rows = await b.listQueuedSurveyMedia(ID);
  assert.deepEqual(rows.map((row) => row.mediaId), [copy.mediaId]);
  await b.removeQueuedSurveyMedia(rows[0]);
  assert.deepEqual(await b.listQueuedSurveyMedia(ID), []);
});

test('a private Safari window stores no file: its bytes are kept, and it comes back as a file', async () => {
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function refuseFiles(row, ...rest) {
    if (row.blob) throw new DOMException('no files here', 'DataCloneError');
    return put.call(this, row, ...rest);
  };
  try {
    const kept = await a.queueSurveyMediaUpload(args());
    assert.equal(kept.onDevice, true);
    const [row] = await b.listQueuedSurveyMedia(ID);
    assert.equal(row.blob.type, 'image/png');
    assert.equal(await row.blob.text(), 'x');
    await b.removeQueuedSurveyMedia(row);
  } finally { IDBObjectStore.prototype.put = put; }
});
