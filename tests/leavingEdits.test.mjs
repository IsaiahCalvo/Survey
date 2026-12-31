// Safari drops the database write a closed page made last: the words and paths
// still open in a closed window were lost (KAL-1053). The second copy in
// localStorage brings the edit back on the next open, once, and never one that
// was already sent or whose document is gone.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';

class Storage {
  map = new Map();
  get length() { return this.map.size; }
  key(at) { return [...this.map.keys()][at] ?? null; }
  getItem(name) { return this.map.get(name) ?? null; }
  setItem(name, value) { this.map.set(name, String(value)); }
  removeItem(name) { this.map.delete(name); }
}
const page = new EventTarget();
Object.assign(globalThis, {
  IDBKeyRange, addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page),
});
Object.defineProperty(globalThis, 'localStorage', { value: new Storage(), configurable: true, writable: true });

const { createAnnotationOutbox } = await import('../src/services/annotationDocOutbox.js');
const { LEAVING_EDIT_PREFIX, keepLeavingEdit, leftEdits } = await import('../src/services/leavingEdits.js');

const edit = (key, extra = {}) => ({
  key, documentId: 'doc', actorUserId: 'me', writerId: 'w', clientSeq: 1, ordinal: 1, incarnation: 0, status: 'pending',
  update: new Uint8Array([1, 2, 250, 0, 7]), ...extra,
});
const waiting = () => [...localStorage.map.keys()].filter((name) => name.startsWith(LEAVING_EDIT_PREFIX));
// What Safari leaves: the copy, and nothing in the database.
const lostByTheDatabase = (record) => keepLeavingEdit({ ...record, scopeKey: `${record.documentId}\u0000${record.actorUserId}` });

let indexedDb;
beforeEach(() => { indexedDb = new IDBFactory(); localStorage.map.clear(); });

test('an edit a closed page left behind is put in the outbox by the next open, once', async () => {
  assert.equal(lostByTheDatabase(edit('a')), true);
  const outbox = await createAnnotationOutbox({ indexedDb });
  const [record, ...more] = await outbox.list('doc', 'me');
  assert.deepEqual([record.key, [...record.update], more.length], ['a', [1, 2, 250, 0, 7], 0]);
  assert.deepEqual(waiting(), []);
});

test('an edit that was already sent, refused, or whose document was deleted does not come back', async () => {
  const outbox = await createAnnotationOutbox({ indexedDb });
  await outbox.settleAccepted(edit('sent'));
  await outbox.put(edit('refused'));
  await outbox.markRejected(['refused']);
  await outbox.deleteMany(['refused']);
  await outbox.deleteDocument('gone');
  for (const record of [edit('sent'), edit('refused'), edit('old', { documentId: 'gone' })]) lostByTheDatabase(record);
  const next = await createAnnotationOutbox({ indexedDb });
  assert.deepEqual([...await next.list('doc', 'me'), ...await next.list('gone', 'me')], []);
  assert.deepEqual(waiting(), []);
});

test('a page that stays open after all leaves no copy, and an edit made at any other time writes none', async () => {
  const outbox = await createAnnotationOutbox({ indexedDb });
  const written = [];
  const set = localStorage.setItem;
  localStorage.setItem = function setItem(name, value) { written.push(name); return set.call(this, name, value); };
  await outbox.put(edit('calm'));
  assert.deepEqual(written, []);
  page.dispatchEvent(new Event('beforeunload'));
  await outbox.put(edit('leaving'));
  delete localStorage.setItem;
  assert.deepEqual(written, [`${LEAVING_EDIT_PREFIX}leaving`]);
  assert.deepEqual(waiting(), []);
  assert.deepEqual((await outbox.list('doc', 'me')).map((record) => record.key), ['calm', 'leaving']);
});

test('an edit still on its way to the database when the page leaves is kept too', async () => {
  const outbox = await createAnnotationOutbox({ indexedDb });
  const written = [];
  const set = localStorage.setItem;
  localStorage.setItem = function setItem(name, value) { written.push(name); return set.call(this, name, value); };
  const put = outbox.put(edit('drawn'));
  page.dispatchEvent(new Event('beforeunload'));
  assert.deepEqual([written.length > 0, new Set(written), waiting()], [true, new Set([`${LEAVING_EDIT_PREFIX}drawn`]), [`${LEAVING_EDIT_PREFIX}drawn`]]);
  await put;
  delete localStorage.setItem;
  assert.deepEqual(waiting(), []); // the page stayed, and the database has it
});

test('a copy that cannot be read is removed, and full or missing storage breaks nothing', () => {
  localStorage.setItem(`${LEAVING_EDIT_PREFIX}bad`, '{');
  assert.deepEqual(leftEdits(), []);
  assert.deepEqual(waiting(), []);
  assert.equal(keepLeavingEdit(edit('big', { update: new Uint8Array(600 * 1024) })), false);
  assert.equal(keepLeavingEdit(edit('x'), { setItem() { throw new Error('full'); } }), false);
  assert.equal(keepLeavingEdit(edit('x'), null), false);
  assert.deepEqual(leftEdits(null), []);
});
