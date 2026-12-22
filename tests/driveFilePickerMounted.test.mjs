// "Open from OneDrive", mounted (KAL-977): a second Connect press clears the
// last answer, and a long file name never squeezes the file's size.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createServer } from 'vite';

let vite;
let DriveFilePicker;
let dom;

before(async () => {
  dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  Object.assign(globalThis, {
    window, document: window.document, HTMLElement: window.HTMLElement,
    Node: window.Node, Element: window.Element, NodeFilter: window.NodeFilter,
    CustomEvent: window.CustomEvent, MutationObserver: window.MutationObserver,
    getComputedStyle: window.getComputedStyle,
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  vite = await createServer({ configFile: false, appType: 'custom', envDir: false, server: { middlewareMode: true, hmr: false } });
  ({ default: DriveFilePicker } = await vite.ssrLoadModule('/src/components/DriveFilePicker.jsx'));
});

after(async () => {
  await vite?.close();
  dom?.window.close();
});

async function withPicker(props, visit) {
  const root = createRoot(document.getElementById('root'));
  const picker = () => [...document.querySelectorAll('[data-drive-picker="true"]')].at(-1); // a closed one may still be fading out
  try {
    await act(async () => root.render(React.createElement(DriveFilePicker, { onPick() {}, onClose() {}, ...props })));
    await visit(picker);
  } finally {
    await act(async () => root.unmount());
  }
}

test('a second Connect press clears "you stopped before saying yes" while it waits', async () => {
  const said = 'Microsoft was not connected: you stopped before saying yes.';
  let presses = 0;
  const connect = async (_provider, { onPage }) => {
    presses += 1;
    if (presses === 1) return { ok: false, error: said };
    onPage({ url: 'https://login.example/', blocked: true });
    return new Promise(() => {});
  };
  const call = async () => ({ error: 'Connect Microsoft first.', code: 'not_connected' });
  await withPicker({ call, connect }, async (picker) => {
    const press = () => act(async () => { [...picker().querySelectorAll('button')].find((b) => b.textContent.trim() === 'Connect Microsoft').click(); });
    await press();
    assert.ok(picker().textContent.includes(said));
    await press();
    assert.ok(picker().textContent.includes('Your browser stopped the sign-in window.'));
    assert.ok(!picker().textContent.includes(said));
  });
});

test('a long file name is cut off before its size is; a long place still shares the row', async () => {
  const file = { driveId: 'd', size: 23 * 1024 };
  const call = async (_action, body) => (!body.recent
    ? { folders: [], places: [], files: [{ ...file, itemId: '1', name: `${'Level 12 mechanical '.repeat(6)}.pdf` }] }
    : { files: [{ ...file, itemId: '2', name: 'Plan.pdf', where: 'Contoso / Projects / North tower' }] });
  await withPicker({ call }, async (picker) => {
    const metas = [...picker().querySelectorAll('.sheet-sync-folder__meta')];
    const size = metas.find((m) => m.textContent === '23 KB');
    const place = metas.find((m) => m.textContent.startsWith('Contoso'));
    assert.match(size.style.flex, /^(none|0 0 auto)$/);
    assert.match(place.style.flex, /^0 1 auto$/);
  });
});
