import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { transformWithOxc } from 'vite';

// The real media window of a Survey Marker. Only what fetches is a stand-in.
async function viewer() {
  const source = readFileSync(new URL('../src/components/SurveyMediaStrip.jsx', import.meta.url), 'utf8')
    .split("import { onServerBack } from '../utils/serverReachable.js';")[1];
  const { code } = await transformWithOxc(`
    import {useState, useEffect, useCallback, useRef} from '${import.meta.resolve('react')}';
    import {createPortal} from '${import.meta.resolve('react-dom')}';
    import {loadFailedWords} from '${new URL('../src/utils/loadFailedWords.js', import.meta.url)}';
    import {sentAWebPage} from '${new URL('../src/utils/webFilterAnswer.js', import.meta.url)}';
    const useFocusTrap = () => {}, Icon = () => null, formatMediaDuration = String, useTooltip = () => () => ({});
    const WAITING_MEDIA_WORDS = '';
    const getSurveyMediaUrl = (ref) => window.link(ref);
    const onServerBack = (fn) => { window.serverBack = fn; return () => { window.serverBack = null; }; };
    ${source}`, 'MediaTest.jsx', { lang: 'jsx' });
  const built = code.replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
  return import('data:text/javascript;base64,' + Buffer.from(built).toString('base64'));
}
const { SurveyMediaViewer } = await viewer();

async function open(t, { link, fetch = async () => ({ ok: true }), item = {} }) {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost/' });
  dom.window.link = link;
  const globals = { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true, fetch };
  const before = Object.getOwnPropertyDescriptors(globalThis);
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  const warn = console.warn;
  console.warn = () => {};
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    console.warn = warn;
    for (const name of Object.keys(globals)) {
      if (before[name]) Object.defineProperty(globalThis, name, before[name]);
      else delete globalThis[name];
    }
  });
  const items = [{ id: 'a', kind: 'photo', path: 'p/a.jpg', name: 'a.jpg', ...item }];
  await act(async () => root.render(React.createElement(SurveyMediaViewer, { items, index: 0, onIndexChange() {}, onClose() {} })));
  const find = (what) => document.querySelector(`.survey-media-viewer ${what}`);
  return {
    win: dom.window,
    img: () => find('img'),
    words: () => find('.survey-media-viewer__loading')?.textContent ?? '',
    button: () => find('.survey-media-viewer__loading button'),
    fails: (what) => act(async () => { find(what).dispatchEvent(new dom.window.Event('error')); }),
  };
}

test('a photo whose link was refused is asked for again by Try again', async (t) => {
  let up = false;
  const h = await open(t, { link: async () => { if (!up) throw new Error('refused'); return 'https://x/a.jpg'; } });
  assert.match(h.words(), /Couldn’t open this file/);
  await act(async () => h.button().click());
  assert.match(h.words(), /Couldn’t open this file/);
  up = true;
  await act(async () => h.button().click());
  assert.equal(h.img().getAttribute('src'), 'https://x/a.jpg');
});

for (const [what, back] of [
  ['the connection', (win) => win.dispatchEvent(new win.Event('online'))],
  ['the server', (win) => win.serverBack()],
]) {
  test(`it comes back by itself with ${what}`, async (t) => {
    let up = false;
    const h = await open(t, { link: async () => { if (!up) throw new Error('refused'); return 'https://x/a.jpg'; } });
    up = true;
    await act(async () => back(h.win));
    assert.ok(h.img());
    assert.equal(h.win.serverBack, null, 'nothing waits once it shows');
  });
}

test('a photo whose bytes never came says so, and the same link is tried again', async (t) => {
  let up = false;
  const h = await open(t, { link: async () => 'https://x/a.jpg', fetch: async () => { if (!up) throw new TypeError('Failed to fetch'); return { ok: true }; } });
  await h.fails('img');
  assert.match(h.words(), /Couldn’t open this file/);
  up = true;
  await act(async () => h.button().click());
  assert.ok(h.img());
});

test('a web filter that answers with a page of its own is a file that never came (KAL-1053)', async (t) => {
  const h = await open(t, { link: async () => 'https://x/a.jpg', fetch: async () => new Response('<html>Blocked</html>', { headers: { 'content-type': 'text/html' } }) });
  await h.fails('img');
  assert.match(h.words(), /Couldn’t open this file/);
  assert.ok(h.button());
});

test('a file that arrives but this browser cannot show has no Try again', async (t) => {
  const h = await open(t, { link: async () => 'https://x/a.heic' });
  await h.fails('img');
  assert.match(h.words(), /This picture can't be shown here/);
  assert.equal(h.button(), null);
});

test('a file this device does not hold has no Try again', async (t) => {
  const h = await open(t, { link: async () => null, item: { path: undefined, unavailable: true } });
  assert.match(h.words(), /isn't stored on this device/);
  assert.equal(h.button(), null);
});
