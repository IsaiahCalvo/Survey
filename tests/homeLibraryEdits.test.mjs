import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';

const url = new URL('../src/home/homeLibraryData.js', import.meta.url);
const source = readFileSync(url, 'utf8')
  .replace(/import .* from '..\/supabaseClient';/, 'const defaultClient = null, isSupabaseAvailable = () => true;')
  .replace(/import .* from '..\/hooks\/libraryChangeBus.js';/, 'const subscribeLibraryChange = () => () => {};')
  .replace(/import .* from '..\/featureFlags.js';/, 'const isFeatureOn = () => true;')
  .replace("from 'react'", "from '" + import.meta.resolve('react') + "'")
  .replace("from './homeLibrary.js'", "from '" + new URL('./homeLibrary.js', url).href + "'")
  .replace("from '../utils/inIdChunks.js'", "from '" + new URL('../utils/inIdChunks.js', url).href + "'");
const { useHomeExtras, loadHomeExtras, recordDocumentOpened, flushWaitingOpens } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

function database() {
  const db = {
    rows: [],
    read: (start, end) => ({ data: db.rows.slice(start, end + 1) }),
    add: (rows) => { db.rows.push(...rows); return {}; },
    remove: () => { db.rows = []; return {}; },
    from() {
      return {
        select() { return this; }, order() { return this; }, eq() { return this; },
        limit(n) { return db.read(0, n - 1); },
        range(start, end) { return db.read(start, end); },
        upsert(rows) { return db.add(rows); },
        delete() { return this; }, in(key) { return key === 'tag' ? db.remove() : this; },
      };
    },
  };
  return db;
}

async function mount(t, opened = false) {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost' });
  const globals = { document: dom.window.document, window: dom.window, localStorage: dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT: true };
  const prior = Object.getOwnPropertyDescriptors(globalThis);
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true });
  const db = database();
  const root = createRoot(document.querySelector('main'));
  function Harness({ userId }) {
    db.api = useHomeExtras({ userId, tags: true, opened, client: db });
    return null;
  }
  db.login = async (userId) => { await act(async () => root.render(createElement(Harness, { userId }))); };
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const key of Object.keys(globals)) {
      if (prior[key]) Object.defineProperty(globalThis, key, prior[key]);
      else delete globalThis[key];
    }
  });
  await db.login('a');
  return db;
}

test('Last opened and labels include entries past the server row cap', async () => {
  const db = database();
  db.rows = Array.from({ length: 5101 }, (_, i) => ({ document_id: String(i), tag: 'Office', opened_at: '2026-01-01' }));
  const { tags, opened } = await loadHomeExtras(db, { tags: true, opened: true });
  assert.deepEqual(tags.get('5100'), ['Office']);
  assert.equal(opened.size, 5101);
});

test('a read started before a completed tag write cannot erase the label', async (t) => {
  const db = await mount(t);
  const wait = Promise.withResolvers();
  const read = db.read;
  db.read = () => { db.read = read; return wait.promise; };
  let pending;
  await act(async () => { pending = db.api.reload(); });
  await act(async () => { await db.api.addTags(['d'], ['Office']); });
  await act(async () => { wait.resolve({ data: [] }); await pending; });
  assert.deepEqual(db.api.tagsByDoc.get('d'), ['Office']);
});

test('remove immediately after add keeps the last choice on the server', async (t) => {
  const db = await mount(t);
  const wait = Promise.withResolvers();
  const add = db.add;
  db.add = async (rows) => { await wait.promise; return add(rows); };
  let addResult, removeResult;
  await act(async () => {
    addResult = db.api.addTags(['d'], ['Office']);
    removeResult = db.api.removeTag(['d'], 'Office');
  });
  await act(async () => { wait.resolve(); await Promise.all([addResult, removeResult]); await db.api.reload(); });
  assert.deepEqual(db.rows, []);
  assert.equal(db.api.tagsByDoc.has('d'), false);
});

test('a delayed response from an old account cannot replace the current labels', async (t) => {
  const db = await mount(t);
  const wait = Promise.withResolvers();
  const read = db.read;
  db.read = () => wait.promise;
  let pending;
  await act(async () => { pending = db.api.reload(); });
  db.read = read;
  await db.login('b');
  await act(async () => { wait.resolve({ data: [{ document_id: 'old', tag: 'Private' }] }); await pending; });
  assert.equal(db.api.tagsByDoc.has('old'), false);
});

test('opening a shared plan does not set Last opened for the next account', async (t) => {
  const db = await mount(t, true);
  const answer = Promise.withResolvers();
  recordDocumentOpened('shared', { userId: 'a', enabled: true, client: { rpc: () => answer.promise } });
  await db.login('b');
  assert.equal(db.api.openedByDoc.has('shared'), false);
  answer.resolve({ data: '2026-12-13T00:00:00Z' });
  await act(async () => db.api.reload());
  assert.equal(db.api.openedByDoc.has('shared'), false);
  await db.login('a');
  assert.equal(db.api.openedByDoc.get('shared'), Date.parse('2026-12-13T00:00:00Z'));
});

test('failed tag requests survive offline in order and replay on reconnect', async (t) => {
  const db = await mount(t);
  const add = db.add;
  db.add = async () => { throw new TypeError('Failed to fetch'); };
  await act(async () => {
    const first = db.api.addTags(['d'], ['Office']);
    const second = db.api.removeTag(['d'], 'Office');
    assert.deepEqual(await Promise.all([first, second]), ['queued', 'queued']);
  });
  const key = 'survey.home.extras.pendingTags.a';
  assert.deepEqual(JSON.parse(localStorage.getItem(key)).map(x => x.op), ['add', 'remove']);
  db.add = add;
  await act(async () => db.api.reload());
  assert.equal(localStorage.getItem(key), null);
  assert.equal(db.api.tagsByDoc.size, 0);
  assert.equal(db.rows.length, 0);
});

test('full device storage must not announce a queued label change', async (t) => {
  const db = await mount(t);
  db.add = () => ({ error: { message: 'Network request failed' } });
  t.mock.method(window.Storage.prototype, 'setItem', () => { throw new Error('Storage full'); });
  await act(async () => { assert.equal(await db.api.addTags(['d'], ['Office']), false); });
  assert.equal(db.api.tagsByDoc.size, 0);
});

test('a late replay after switching accounts cannot drop the next offline label', async (t) => {
  const db = await mount(t);
  const key = 'survey.home.extras.pendingTags.a';
  const first = { op: 'add', rows: [{ document_id: 'one', tag: 'Office' }] };
  const second = { op: 'add', rows: [{ document_id: 'two', tag: 'Parking' }] };
  localStorage.setItem(key, JSON.stringify([first, second]));
  const wait = Promise.withResolvers();
  const add = db.add;
  let attempts = 0;
  db.add = (rows) => {
    if (++attempts === 1) return wait.promise;
    if (rows[0].document_id === 'two') return { error: { message: 'Failed to fetch' } };
    return add(rows);
  };
  let pending;
  await act(async () => { pending = db.api.reload(); });
  assert.equal(attempts, 1);
  await db.login('b');
  await db.login('a');
  await act(async () => { wait.resolve({}); await pending; });
  const remaining = JSON.parse(localStorage.getItem(key) || '[]');
  assert.deepEqual(remaining.map(op => op.rows), [second.rows]);
  db.add = add;
  await act(async () => db.api.reload());
  assert.equal(localStorage.getItem(key), null);
  assert.deepEqual(db.api.tagsByDoc.get('two'), ['Parking']);
});

test('a quick edit during a delayed read keeps unrelated server labels', async (t) => {
  const db = await mount(t);
  const prior = { document_id: 'old', tag: 'Office' };
  db.rows.push(prior);
  const wait = Promise.withResolvers();
  const read = db.read;
  db.read = () => { db.read = read; return wait.promise; };
  let pending;
  await act(async () => { pending = db.api.reload(); });
  await act(async () => { await db.api.addTags(['new'], ['Kitchen']); });
  await act(async () => { wait.resolve({ data: [prior] }); await pending; });
  assert.deepEqual(db.api.tagsByDoc.get('old'), ['Office']);
  assert.deepEqual(db.api.tagsByDoc.get('new'), ['Kitchen']);
});

test('two rejected offline edits roll back to the saved labels if a reload also fails', async (t) => {
  const db = await mount(t);
  await act(async () => { await db.api.addTags(['saved'], ['Office']); });
  db.add = db.read = () => ({ error: { message: 'Failed to fetch' } });
  t.mock.method(window.Storage.prototype, 'setItem', () => { throw new Error('Storage full'); });
  await act(async () => {
    const first = db.api.addTags(['one'], ['Lab']);
    const second = db.api.addTags(['two'], ['Lobby']);
    assert.deepEqual(await Promise.all([first, second]), [false, false]);
  });
  assert.deepEqual(Object.fromEntries(db.api.tagsByDoc), { saved: ['Office'] });
});

// KAL-1044: a file opened with no signal lost its "Last opened" at the next start.
test('an open made with no signal is kept, shown, and sent later with its own time', async (t) => {
  const db = await mount(t, true);
  let up = false;
  const calls = [];
  db.rpc = async (name, args) => {
    if (!up) return { error: { message: 'TypeError: Failed to fetch' } };
    calls.push([name, args]);
    return { data: args.p_opened_at };
  };
  const kept = () => JSON.parse(localStorage.getItem('survey_home_opens_waiting_a') || '{}');
  await act(async () => { recordDocumentOpened('doc-1', { client: db, enabled: true, userId: 'a' }); });
  const at = kept()['doc-1'];
  assert.ok(at > 0);
  await db.login('b');
  await db.login('a');
  assert.equal(db.api.openedByDoc.get('doc-1'), at, 'still there after a new start');
  up = true;
  await flushWaitingOpens(db, 'a');
  assert.deepEqual(calls, [['mark_document_opened_at', { p_document_id: 'doc-1', p_opened_at: new Date(at).toISOString() }]]);
  assert.deepEqual(kept(), {});
});
