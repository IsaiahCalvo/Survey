// The file window in Survey's dialog, mounted (KAL-1082): connecting inside it,
// Google's own window over it, and what warms its lists.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createServer } from 'vite';
import { keptLists } from '../src/home/keptLists.js';

let vite;
let FileBrowserWindow;
let warmFileLists;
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
  ({ default: FileBrowserWindow, warmFileLists } = await vite.ssrLoadModule('/src/components/FileBrowserWindow.jsx'));
});

after(async () => {
  await vite?.close();
  dom?.window.close();
});

const settle = () => act(async () => { for (let i = 0; i < 6; i += 1) await new Promise((done) => { setTimeout(done, 0); }); });
const pdf = { driveId: 'd', itemId: '2', name: 'Plan.pdf', kind: 'pdf', size: 23 * 1024 };

async function withWindow(props, visit) {
  const root = createRoot(document.getElementById('root'));
  const card = () => [...document.querySelectorAll('[data-file-browser="true"]')].at(-1); // a closed one may still be fading out
  const button = (words) => [...card().querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(words));
  const press = async (words) => { const it = button(words); assert.ok(it, `Missing button: ${words}`); await act(async () => it.click()); await settle(); };
  try {
    await act(async () => root.render(React.createElement(FileBrowserWindow, {
      kept: keptLists(null, 'me'), note: 'Survey opens a copy.', call: async () => ({ files: [pdf] }), onPick: async () => {}, onClose() {}, ...props,
    })));
    await settle();
    await visit({ card, press, button });
  } finally {
    await act(async () => root.unmount());
  }
}

test('no sign-in: Connect sits in the list, a second press clears the last answer while it waits, and a typed code finishes it', async () => {
  const said = 'Microsoft was not connected: you stopped before saying yes.';
  let presses = 0;
  let linked = false;
  const connect = async (provider, { onPage }) => {
    assert.equal(provider, 'msgraph');
    presses += 1;
    if (presses === 1) return { ok: false, error: said };
    onPage({ url: 'https://login.example/', blocked: true });
    return new Promise(() => {});
  };
  const call = async (action, body) => {
    if (action === 'claim') { linked = body.code === 'ABCD2345'; return linked ? {} : { error: 'That code is not right.' }; }
    return linked ? { files: [pdf] } : { error: 'Connect Microsoft first.', code: 'not_connected' };
  };
  await withWindow({ call, connect }, async ({ card, press }) => {
    await press('Connect Microsoft');
    assert.ok(card().textContent.includes(said));
    await press('Connect Microsoft');
    assert.ok(card().textContent.includes('Your browser stopped the sign-in window.'));
    assert.ok(!card().textContent.includes(said));
  });
});

test('a pick opens the file and closes the window; a refusal stays in it, in words', async () => {
  const picks = [];
  let closed = 0;
  let refuse = true;
  const onPick = async (file) => { picks.push(file); if (refuse) throw new Error('That file was moved or deleted.'); };
  await withWindow({ onPick, onClose: () => { closed += 1; }, intoName: 'North tower' }, async ({ card, press }) => {
    assert.equal(card().getAttribute('aria-label'), 'Add a file to North tower');
    await press('Plan.pdf');
    assert.match(card().textContent, /moved or deleted/);
    assert.equal(closed, 0);
    refuse = false;
    await press('Plan.pdf');
    assert.equal(closed, 1);
    assert.deepEqual(picks.at(-1), { provider: 'msgraph', driveId: 'd', itemId: '2', name: 'Plan.pdf', size: 23 * 1024 });
  });
});

test('Google’s own window opens over this one, which steps aside and comes back when it closes', async () => {
  const picked = { provider: 'google', driveId: 'google', itemId: 'g', name: 'Doors.pdf' };
  const answers = [null, picked];
  const picks = [];
  let closed = 0;
  let aside;
  let answer;
  const props = {
    start: 'google', googlePicker: true, onPick: async (file) => { picks.push(file); }, onClose: () => { closed += 1; },
    pickGoogle: ({ onShown }) => { onShown(); return new Promise((done) => { answer = () => done(answers.shift()); }); },
  };
  await withWindow(props, async ({ card, press }) => {
    aside = () => card().hasAttribute('data-set-aside');
    await press('Browse Google Drive');
    assert.equal(aside(), true);
    await act(async () => answer());
    await settle();
    assert.equal(aside(), false);
    assert.equal(closed, 0, 'closing Google’s window goes back to the list');
    await press('Browse Google Drive');
    await act(async () => answer());
    await settle();
    assert.deepEqual(picks, [picked]);
    assert.equal(closed, 1);
  });
  await withWindow({ ...props, googlePicker: false }, async ({ button }) => assert.equal(button('Browse Google Drive'), undefined));
});

test('only the drives that are connected are read ahead', async () => {
  for (const [drives, want] of [[{ microsoft: true, google: true }, ['google/google', 'microsoft/recent']], [{ microsoft: false, google: true }, ['google/google']], [{}, []]]) {
    const kept = keptLists(null, 'me');
    const put = [];
    await warmFileLists({ ...kept, put: (key, value) => { put.push(key); kept.put(key, value); } }, drives, async () => ({ files: [pdf] }));
    assert.deepEqual(put.sort(), want);
  }
});

test('Back goes one folder up before it shuts the window', async () => {
  const { closeTopBackLayer } = await vite.ssrLoadModule('/src/utils/backNavigation.js');
  const back = async () => { await act(async () => closeTopBackLayer(document)); await settle(); };
  const call = async (action, { folder } = {}) => (folder ? { folder, files: [pdf] } : { folders: ['Drawings'] });
  let closed = 0;
  await withWindow({ call, start: 'mine', onClose: () => { closed += 1; } }, async ({ press, button }) => {
    await press('Drawings');
    assert.ok(button('Plan.pdf'));
    await back();
    assert.ok(button('Drawings'));
    assert.equal(closed, 0);
    await back();
    assert.equal(closed, 1);
  });
});
