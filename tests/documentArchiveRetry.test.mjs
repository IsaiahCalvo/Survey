import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { archiveTrouble } from '../src/home/projectNameRules.js';
import { archivedMessage } from '../src/home/documentSelection.js';
import { createToastStore } from '../src/utils/toastQueue.js';
import { failureWords } from '../src/utils/failureWords.js';
import { showToast } from '../src/utils/toast.js';

const read = (path) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
const dashboard = read('Dashboard.jsx');
const body = dashboard.slice(dashboard.indexOf('  const hubDeleteDocuments ='), dashboard.indexOf('  const hubDeleteProjects ='));
const a = { id: 'a', name: 'One.pdf' };
const b = { id: 'b', name: 'Two.pdf' };
const c = { id: 'c', name: 'Three.pdf' };
const success = (succeeded) => ({ succeeded, failed: [] });

// Exercise the real Dashboard callbacks with synthetic archive and list providers.
function setup(archive, refresh = async () => {}, restore = success) {
  const undo = [], notices = [], attempts = [], restores = [];
  const scope = { current: { userId: 'me', projectId: null, documents: [a, b, c] } };
  const deps = {
    archiveScope: scope,
    user: { id: 'me' },
    selectedProjectId: null,
    documentArchivesInFlight: { current: new Set() },
    activeDocumentUndo: { current: null },
    setDocuments: (update) => { scope.current.documents = update(scope.current.documents); },
    refetchDocuments: refresh,
    refetchAllDocuments: refresh,
    archivedMessage,
    archiveItems: async (items) => { attempts.push(items.map((doc) => doc.id)); return archive(items); },
    restoreArchiveItems: async (items) => { restores.push(items.map((doc) => doc.id)); return restore(items); },
    showToast: (message, type, options) => notices.push({ message, type, ...options }),
    enqueueArchiveUndo: (toast) => undo.push(toast),
    notifyLibraryChanged() {},
    console: { error() {} },
    serializeError: String,
    failureWords,
    archiveTrouble,
  };
  const run = new Function(...Object.keys(deps), body + '\nreturn hubDeleteDocuments;')(...Object.values(deps));
  return { run, scope, undo, notices, attempts, restores, visible: () => scope.current.documents.map((f) => f.id).sort() };
}

test('partial archive removes rows immediately, then offers Undo and Retry for disjoint file sets', async () => {
  const s = setup((items) => items.length === 3
    ? { succeeded: [items[0], items[2]], failed: [{ item: items[1], error: 'Offline' }] }
    : success(items));
  const done = s.run([a, b, c]);
  assert.deepEqual(s.visible(), []);
  assert.equal(await done, false);
  assert.deepEqual(s.visible(), ['b']);
  assert.equal(s.undo[0].count, 2);
  assert.equal(s.undo[0].message, 'Moved 2 documents to Archive');
  assert.match(s.notices[0].message, /Two.pdf.*Offline/);
  assert.equal(s.notices[0].action.label, 'Try again');
  s.undo[0].onUndo();
  await setImmediate();
  assert.deepEqual(s.restores, [['a', 'c']]);
  assert.deepEqual(s.visible(), ['a', 'b', 'c']);
  s.notices[0].action.onClick();
  await setImmediate();
  assert.deepEqual(s.attempts, [['a', 'b', 'c'], ['b']]);
  assert.deepEqual(s.visible(), ['a', 'c']);
});

test('a rejected request and failed refresh leave the files available for retry', async () => {
  const offline = async () => { throw new Error('No network'); };
  const s = setup(offline, offline);
  assert.equal(await s.run([a, c]), false);
  assert.deepEqual(s.visible(), ['a', 'b', 'c']);
  assert.equal(s.undo.length, 0);
  assert.match(s.notices[0].message, /2 files.*No network/);
  s.notices[0].action.onClick();
  await setImmediate();
  assert.deepEqual(s.attempts, [['a', 'c'], ['a', 'c']]);
  assert.deepEqual(s.visible(), ['a', 'b', 'c']);
});

test('overlapping deletes cannot resubmit files or drop unrelated rows while waiting', async () => {
  let finish;
  const s = setup((items) => new Promise((resolve) => { finish = () => resolve(success(items)); }));
  const done = s.run([a]);
  assert.equal(await s.run([a, b]), false);
  assert.deepEqual(s.attempts, [['a']]);
  assert.deepEqual(s.visible(), ['b', 'c']);
  finish();
  assert.equal(await done, true);
  assert.equal(s.undo.length, 1);
});

test('a failed refresh does not invalidate a successful archive or dismiss Undo', async () => {
  const s = setup(success, async () => { throw new Error('Offline'); });
  assert.equal(await s.run([a]), true);
  assert.equal(s.notices.length, 0);
  s.undo[0].onUndo();
  await setImmediate();
  assert.deepEqual(s.restores, [['a']]);
});

test('stale retries cannot cross accounts, disappearances or project changes', async () => {
  for (const change of [{ userId: 'other' }, { projectId: 'new' }, { documents: [a, c] }]) {
    const s = setup((items) => ({ succeeded: [], failed: items.map((item) => ({ item, error: 'Offline' })) }));
    assert.equal(await s.run([a, b]), false);
    Object.assign(s.scope.current, change);
    s.notices[0].action.onClick();
    assert.deepEqual(s.attempts, [['a', 'b']]);
    assert.match(s.notices.at(-1).message, /Select the files again/);
  }
});

test('pending actions cannot clear a newer selection in the ledger or project view', () => {
  assert.match(read('home/DocumentsLedger.jsx'), /current === selDocs \? new Set\(\) : current/);
  assert.match(read('home/ProjectsFolderTree.jsx'), /if \(onDeleteDocuments\) return onDeleteDocuments\(targets\)/);
});

test('out-of-order completions combine the live Undo without replaying an older click', async () => {
  const finish = {};
  const s = setup((items) => new Promise((resolve) => { finish[items[0].id] = () => resolve(success(items)); }));
  const first = s.run([a]);
  const second = s.run([b]);
  finish.b();
  await second;
  finish.a();
  await first;
  assert.equal(s.undo.at(-1).message, 'Moved 2 documents to Archive');
  s.undo[0].onUndo();
  assert.deepEqual(s.restores, []);
  s.undo.at(-1).onUndo();
  s.undo.at(-1).onUndo();
  await setImmediate();
  assert.deepEqual(s.restores, [['b', 'a']]);
  assert.deepEqual(s.visible(), ['a', 'b', 'c']);
});

test('two same-named failed batches keep distinct Retry actions through the toast bus', async (t) => {
  const store = createToastStore({ exitMs: () => 0 });
  const previousWindow = globalThis.window;
  globalThis.window = { dispatchEvent: ({ detail }) => store.add(detail) };
  t.after(() => {
    store.dispose();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });
  const s = setup((items) => ({ succeeded: [], failed: items.map((item) => ({ item, error: 'Offline' })) }));
  const docs = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: 'Sheet.pdf' }));
  s.scope.current.documents = docs;
  await s.run(docs.slice(0, 2));
  await s.run(docs.slice(2));
  for (const { message, type, action } of s.notices) {
    assert.match(message, /Sheet.pdf/);
    showToast(message, type, { action });
  }
  const live = store.getToasts();
  assert.equal(live.length, 2);
  assert.notEqual(live[0].action.id, live[1].action.id);
  store.runAction(live[1].id);
  store.runAction(live[0].id);
  await setImmediate();
  assert.deepEqual(s.attempts.slice(2), [['c', 'd'], ['a', 'b']]);
});

test('Undo never displays a rejected restore even if both refresh reads also fail', async () => {
  const offline = async () => { throw new TypeError('Failed to fetch'); };
  const s = setup(success, offline, offline);
  await s.run([a]);
  s.undo[0].onUndo();
  assert.deepEqual(s.visible(), ['b', 'c']);
  await setImmediate();
  assert.deepEqual(s.visible(), ['b', 'c']);
  assert.match(s.notices.at(-1).message, /restore from Archive\. We can’t reach the server/);
});

test('a pending Undo blocks a repeat archive and inserts only confirmed restorations', async () => {
  let finish;
  const s = setup(success, async () => { throw new Error('Offline'); }, (items) =>
    new Promise((resolve) => {
      finish = () => resolve({ succeeded: [items[0]], failed: [{ item: items[1], error: 'Denied' }] });
    }));
  await s.run([a, b]);
  s.undo[0].onUndo();
  assert.equal(await s.run([a]), false);
  assert.deepEqual(s.attempts, [['a', 'b']]);
  assert.deepEqual(s.visible(), ['c']);
  finish();
  await setImmediate();
  assert.deepEqual(s.visible(), ['a', 'c']);
  assert.equal(s.notices.at(-1).message, 'Couldn’t restore Two.pdf. Denied');
  assert.equal(await s.run([a]), true);
  assert.equal(s.undo.at(-1).count, 1);
});
