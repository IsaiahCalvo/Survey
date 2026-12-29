// KAL-1051: one document in two tabs of one browser, a photo added with no
// signal. Back online both tabs sent it; the slower one then deleted it.
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';

const ID = '11111111-2222-4333-8444-555555555555';
// The browser's turn-taking between tabs, one holder at a time by name.
const turns = new Map();
const locks = { request: (name, work) => { const run = (turns.get(name) || Promise.resolve()).then(work); turns.set(name, run.catch(() => {})); return run; } };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, locks }, configurable: true });
// Each import with its own address is a tab: its own memory, the same store.
const tab = (name) => import(`../src/services/surveyMediaUploadQueue.js?tab=${name}`);
const [a, b] = [await tab('a'), await tab('b')];
const photo = () => new Blob(['x'], { type: 'image/png' });

test('two tabs that come back online together send a photo once and keep it', async () => {
  await a.queueSurveyMediaUpload({ documentId: ID, markerId: 'm', file: photo(), kind: 'photo' });
  const sent = []; const deleted = []; const refs = [];
  const flush = (t) => t.flushSurveyMediaUploads(ID, {
    upload: async (item) => { sent.push(item.mediaId); await new Promise((done) => { setImmediate(done); }); return { id: item.mediaId }; },
    addRef: async (_marker, ref) => { refs.push(ref.id); return true; },
    onRemoved: (ref) => deleted.push(ref.id),
  });
  await Promise.all([flush(a), flush(b)]);
  assert.equal(sent.length, 1);
  assert.deepEqual(refs, sent);
  assert.deepEqual(deleted, [], 'nobody took the photo off: it is not deleted');
});

test('a photo one tab sent is no longer waiting in the tab that took it, and that tab hears of it', async () => {
  const item = await a.queueSurveyMediaUpload({ documentId: ID, markerId: 'm', file: photo(), kind: 'photo' });
  assert.equal((await b.listQueuedSurveyMedia(ID)).length, 1);
  const heard = new Promise((resolve) => { a.onSurveyMediaQueueChange(resolve); });
  await b.removeQueuedSurveyMedia(item);
  assert.equal(await heard, ID);
  assert.deepEqual(await a.listQueuedSurveyMedia(ID), []);
  assert.equal((await a.listQueuedDocuments()).size, 0);
});
