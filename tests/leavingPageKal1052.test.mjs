/* The last mark drawn before a reload is asked for and its transaction ended
   in the same turn, since a page that is gone never hears an answer
   (KAL-1052: words typed in a callout were lost on a reload). */
import test from 'node:test';
import assert from 'node:assert/strict';

const listeners = {};
globalThis.addEventListener = (type, fn) => { (listeners[type] ||= []).push(fn); };
await import('fake-indexeddb/auto');
const { createAnnotationOutbox } = await import('../src/services/annotationDocOutbox.js');
const { pageIsLeaving } = await import('../src/utils/leavingPage.js');

const record = (seq, incarnation = 0) => ({
  key: ['doc', 'me', 'w', seq].join('\u0000'), documentId: 'doc', actorUserId: 'me',
  writerId: 'w', clientSeq: seq, ordinal: seq, status: 'pending', incarnation, update: new Uint8Array([seq]),
});

test('a write as the page leaves is asked for and ended at once', async () => {
  const outbox = await createAnnotationOutbox();
  await outbox.put(record(1));
  const { put } = IDBObjectStore.prototype;
  const { commit } = IDBTransaction.prototype;
  const did = [];
  IDBObjectStore.prototype.put = function guarded(...args) { did.push('put'); return put.apply(this, args); };
  IDBTransaction.prototype.commit = function guarded(...args) { did.push('commit'); return commit.apply(this, args); };
  try {
    assert.equal(pageIsLeaving(), false);
    const usual = outbox.put(record(2));
    assert.deepEqual(did, [], 'the usual write waits for its check');
    await usual;
    did.length = 0;
    listeners.beforeunload.forEach((fn) => fn());
    assert.equal(pageIsLeaving(), true);
    const last = outbox.put(record(3));
    assert.deepEqual(did, ['put', 'commit']);
    await last;
    assert.equal((await outbox.list('doc', 'me')).length, 3);

    // The page stayed and the file was deleted meanwhile: nothing is left.
    await assert.rejects(outbox.put(record(4, 7)), (error) => error?.code === 'ANNOTATION_DOCUMENT_DELETED');
    assert.equal((await outbox.list('doc', 'me')).length, 3);
  } finally {
    IDBObjectStore.prototype.put = put;
    IDBTransaction.prototype.commit = commit;
  }
});
