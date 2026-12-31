// KAL-1051: Share or Settings opened for the first time with no internet took
// the whole page down. A window that can't load says why and closes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<div id="root"></div>', { url: 'https://app.example/' });
let online = false;
Object.defineProperty(dom.window.navigator, 'onLine', { get: () => online });
for (const key of ['window', 'document', 'HTMLElement', 'Node', 'CustomEvent', 'Event']) globalThis[key] = key === 'window' ? dom.window : dom.window[key];
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// Timers are kept and run by hand, so nothing here waits for the clock.
const timers = [];
dom.window.setTimeout = (fn) => timers.push(fn);
const warmedAhead = async () => { while (timers.length) { timers.shift()(); await settle(); } };

const { act, createElement, Suspense } = await import('react');
const { createRoot } = await import('react-dom/client');
const { flushSync } = await import('react-dom');
const { lateDialog, latePanel } = await import('../src/utils/lateWindow.js');
const settle = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise((done) => { setImmediate(done); }); });

async function shown(element) {
  const host = dom.window.document.createElement('div');
  const root = createRoot(host);
  await act(async () => { root.render(createElement(Suspense, { fallback: 'loading' }, element)); });
  await settle();
  return { host, root };
}

test('a window asked for offline is not fetched, and closes itself; online it opens', async () => {
  online = false;
  let fetches = 0; let closed = 0;
  const { Component } = lateDialog(async () => { fetches += 1; return { default: () => 'the window' }; }, 'Share');
  const shut = await shown(createElement(Component, { open: false, onClose: () => { closed += 1; } }));
  assert.equal(closed, 0, 'one that is mounted shut has nothing to close');
  await act(async () => { shut.root.render(createElement(Suspense, { fallback: 'loading' }, createElement(Component, { open: true, onClose: () => { closed += 1; } }))); });
  assert.deepEqual([fetches, closed, shut.host.textContent], [0, 1, '']);
  online = true;
  await act(async () => { dom.window.dispatchEvent(new dom.window.Event('online')); });
  await settle();
  assert.equal(shut.host.textContent, 'the window');
});

test('a panel says why in its place, and fills in when the connection is back', async () => {
  online = false;
  const Panel = latePanel(async () => ({ default: () => 'the panel' }), 'Search');
  const { host } = await shown(createElement(Panel));
  assert.match(host.textContent, /offline, and Search needs a connection the first time/);
  online = true;
  await act(async () => { dom.window.dispatchEvent(new dom.window.Event('online')); });
  await settle();
  assert.equal(host.textContent, 'the panel');
});

test('a panel whose code is already here shows in its first render, not after a stand-in', async () => {
  online = true;
  const Panel = latePanel(async () => ({ default: () => 'at once' }), 'Search');
  await Panel.load();
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(createElement(Panel)));
  assert.equal(host.textContent, 'at once');
  root.unmount();
});

test('a fetch that fails while online never throws to the page', async () => {
  online = true;
  let closed = 0;
  const { Component } = lateDialog(async () => { throw new TypeError('Failed to fetch dynamically imported module'); }, 'Settings');
  const { host } = await shown(createElement(Component, { isOpen: true, onClose: () => { closed += 1; } }));
  assert.deepEqual([closed, host.textContent], [1, '']);
});

test('what was fetched ahead opens with no internet', async () => {
  online = true;
  const dialog = lateDialog(async () => ({ default: () => 'Settings window' }), 'Settings');
  const Panel = latePanel(async () => ({ default: () => 'Search panel' }), 'Search');
  await warmedAhead();
  online = false;
  assert.equal((await shown(createElement(dialog.Component, { isOpen: true }))).host.textContent, 'Settings window');
  assert.equal((await shown(createElement(Panel))).host.textContent, 'Search panel');
});

test('no window goes back to a bare React.lazy', () => {
  const bare = /\blazy\(\(\) => import\(/;
  for (const file of ['components/MeasureEditPopover.jsx', 'components/CounterSeriesMenu.jsx', 'components/DocumentVersionsButton.jsx', 'home/TemplatesEditor.jsx', 'home/AccessManagementModal.jsx', 'home/ProjectsFolderTree.jsx']) {
    assert.doesNotMatch(readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'), bare, file);
  }
});

test('code fetched ahead that does not come is tried again later, and never reloads the page', async () => {
  online = true;
  const { isFetchingAhead } = await import('../src/utils/fetchAhead.js');
  let tries = 0; const flagged = [];
  const dialog = lateDialog(async () => {
    tries += 1;
    flagged.push(isFetchingAhead());
    if (tries === 1) throw new TypeError('Importing a module script failed.');
    return { default: () => 'Library window' };
  }, 'Library');
  await warmedAhead();
  assert.deepEqual([tries, flagged, isFetchingAhead()], [2, [true, true], false]);
  online = false;
  assert.equal((await shown(createElement(dialog.Component, { isOpen: true }))).host.textContent, 'Library window');
  assert.match(readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8'), /vite:preloadError[\s\S]{0,900}if \(isFetchingAhead\(\)\) return;/);
});

test('a page reloads for missing code only when a newer version is out', async () => {
  const { newerBuildIsOut } = await import('../src/utils/newerBuild.js');
  const { document: doc } = new JSDOM('<script type="module" src="./assets/index-AAA.js"></script>').window;
  const page = (html, ok = true) => async () => ({ ok, text: async () => html });
  assert.equal(await newerBuildIsOut({ doc, fetchImpl: page('<script src="./assets/index-AAA.js">') }), false);
  assert.equal(await newerBuildIsOut({ doc, fetchImpl: page('<script src="./assets/index-BBB.js">') }), true);
  assert.equal(await newerBuildIsOut({ doc, fetchImpl: page('', false) }), false);
  assert.equal(await newerBuildIsOut({ doc, fetchImpl: async () => { throw new TypeError('Load failed'); } }), false);
});
