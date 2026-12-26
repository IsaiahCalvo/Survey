// KAL-980 (2026-12-24): an open document that nobody touches asked for its
// versions every 20 s and for its sharing every 30 s, all day: 450 of the 536
// calls an idle tab made in half an hour. The database now says when either
// changes (rows:document:<id>), so while those notes arrive each is read again
// only every 5 minutes, in case one was lost.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { fakeNotesClient } from './helpers/rowNote.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

let dom;
let vite;
let React;
let act;
let createRoot;
let useDocumentVersions;
const client = fakeNotesClient();
const realNow = Date.now;

before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    Event: dom.window.Event,
    CustomEvent: dom.window.CustomEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
    localStorage: dom.window.localStorage,
    sessionStorage: dom.window.sessionStorage,
  });
  Object.defineProperty(document, 'visibilityState', { configurable: true, writable: true, value: 'visible' });
  React = (await import('react')).default;
  ({ act } = await import('react'));
  ({ createRoot } = await import('react-dom/client'));
  globalThis.__idleNotesClient = client;
  const { createServer } = await import('vite');
  vite = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false },
    ssr: { external: ['@survey/shared'] },
    plugins: [{
      name: 'stub-supabase-client',
      enforce: 'pre',
      resolveId: (id) => (/\/supabaseClient(\.js)?$/.test(id) ? '\0virtual:supabase' : null),
      load: (id) => (id === '\0virtual:supabase' ? 'export const supabase = globalThis.__idleNotesClient;' : null),
    }],
  });
  ({ useDocumentVersions } = await vite.ssrLoadModule('/src/components/DocumentVersionsButton.jsx'));
});

after(async () => {
  Date.now = realNow;
  delete globalThis.__idleNotesClient;
  await vite?.close();
  dom?.window.close();
});

test('an open copy hears of a new version, and asks rarely while it does', async () => {
  let now = 1_000_000;
  Date.now = () => now;
  let nextId = 1;
  const timers = new Map();
  window.setTimeout = (fn, delay) => { timers.set(nextId, { fn, delay, at: now + delay }); return nextId++; };
  window.clearTimeout = (id) => { timers.delete(id); };
  const settle = async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); };
  const pass = async (ms) => {
    now += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at > now) continue;
      timers.delete(id);
      await act(async () => { timer.fn(); await settle(); });
    }
  };
  const delays = () => [...timers.values()].map((timer) => timer.delay);

  let asks = 0;
  let current = true;
  client.rpc = async (name) => {
    assert.equal(name, 'document_versions');
    asks += 1;
    return { data: [{ id: 'doc-1', name: 'Plan.pdf', is_current: current, version_number: 1 }], error: null };
  };
  const told = [];
  function Harness() {
    useDocumentVersions('doc-1', () => {}, (id, superseded) => told.push([id, superseded]));
    return null;
  }
  const root = createRoot(document.getElementById('root'));
  await act(async () => { root.render(React.createElement(Harness)); await settle(); });
  const [channel] = client.channels;
  assert.equal(channel.topic, 'rows:document:doc-1');
  assert.equal(asks, 1);
  assert.deepEqual(delays(), [20_000], 'no notes yet: the short recheck');

  // The look after the join covers what changed before it. Then the long wait.
  await act(async () => { channel.status('SUBSCRIBED'); });
  await pass(20_000);
  assert.equal(asks, 2);
  assert.deepEqual(delays(), [300_000]);

  // Someone else uploads a new version. Notes that come together are one look.
  current = false;
  await act(async () => {
    channel.note('documents', 'UPDATE', { id: 'doc-1' });
    channel.note('documents', 'UPDATE', { id: 'doc-1' });
  });
  await pass(1_500);
  assert.equal(asks, 3);
  assert.deepEqual(told.at(-1), ['doc-1', true]);
  assert.deepEqual(delays(), [300_000]);

  // The notes stop coming: back to the short recheck at once.
  await act(async () => { channel.status('CHANNEL_ERROR', new Error('socket closed')); });
  assert.deepEqual(delays(), [20_000]);

  await act(async () => { channel.note('documents', 'UPDATE', { id: 'doc-1' }); root.unmount(); });
  assert.deepEqual(delays(), [], 'nothing is left waiting after it closes');
});

test('the sharing check reads every 5 minutes while its notes arrive', () => {
  const provider = read('src/components/collab/YDocProvider.jsx');
  assert.match(provider, /if \(!options\?\.force && notesUp && Date\.now\(\) - lastReadAt < 5 \* 60_000\) return;/);
  assert.match(provider, /lastReadAt = changes === changesBefore \? Date\.now\(\) : 0;/, 'a change during the read is read again');
});

test('the database sends a note when a version is replaced, deleted or put back', () => {
  const file = readdirSync(new URL('../supabase/migrations/', import.meta.url)).find((f) => f.endsWith('_kal_980_version_note.sql'));
  const sql = read(`supabase/migrations/${file}`);
  for (const column of ['locked_at', 'locked_by', 'locked_label', 'user_archived_at', 'superseded_by']) {
    assert.match(sql, new RegExp(`OLD\\.${column} IS DISTINCT FROM NEW\\.${column}`));
  }
});
