// KAL-863 desktop sweep: the Undo toast lifts 40px when the Survey panel's
// footer comes up (UndoToast.css), and it jumped there in one frame
// (measured at 1440: top 853 -> 813 in one frame). It now glides there over
// --motion-toast (watchFixedPlace, the same glide as the phone's sheet
// lift); a window resize only takes the place,
// and reduced motion moves it at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { transformWithOxc } from 'vite';

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('..', import.meta.url));

async function loadUndoToast() {
  const file = path.join(repoRoot, 'src/components/collab/UndoToast.jsx');
  let source = (await readFile(file, 'utf8'))
    .replace("from 'react';", `from ${JSON.stringify(pathToFileURL(require.resolve('react')).href)};`)
    .replace("from 'react-dom';", `from ${JSON.stringify(pathToFileURL(require.resolve('react-dom')).href)};`)
    .replace("from '../../utils/motion.js';", `from ${JSON.stringify(pathToFileURL(path.join(repoRoot, 'src/utils/motion.js')).href)};`)
    .replace("import './UndoToast.css';", '');
  const out = await transformWithOxc(source, file, { lang: 'jsx' });
  source = out.code.replaceAll('"react/jsx-runtime"', JSON.stringify(pathToFileURL(require.resolve('react/jsx-runtime')).href));
  const dir = await mkdtemp(path.join(tmpdir(), 'undo-toast-glide-'));
  const modulePath = path.join(dir, 'UndoToast.mjs');
  await writeFile(modulePath, source);
  return { mod: await import(pathToFileURL(modulePath).href), cleanup: () => rm(dir, { recursive: true, force: true }) };
}

function setupDom({ reduced = false } = {}) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  dom.window.matchMedia = (q) => ({ matches: reduced && q === '(prefers-reduced-motion: reduce)', addEventListener() {}, removeEventListener() {} });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const state = { top: 853, animations: [] };
  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetTop', { configurable: true, get() { return state.top; } });
  dom.window.HTMLElement.prototype.animate = function animate(frames, options) {
    const anim = { frames, options, id: '', cancel() {} };
    state.animations.push(anim);
    return anim;
  };
  dom.window.HTMLElement.prototype.getAnimations = () => [];
  return { dom, state };
}

const frames = (n) => new Promise((resolve) => setTimeout(resolve, n * 20));

test('the Undo toast glides 40px when its place moves under it', async () => {
  const { state } = setupDom();
  const { mod, cleanup } = await loadUndoToast();
  const root = createRoot(document.getElementById('root'));
  try {
    await act(async () => root.render(React.createElement(mod.UndoToast, { toast: { message: 'Moved to Archive', onUndo() {} }, onDismiss() {} })));
    await act(async () => frames(3));
    assert.equal(state.animations.length, 0, 'nothing moves while it stays put');
    state.top = 813; // the Survey panel's footer lifted it
    await act(async () => frames(3));
    assert.equal(state.animations.length, 1);
    const [anim] = state.animations;
    // The glide keeps the toast's translateX(-50%) centring (watchFixedPlace,
    // shared with the phone's sheet lift).
    assert.deepEqual(anim.frames, [{ transform: 'translateX(-50%) translateY(40px)' }, { transform: 'translateX(-50%) translateY(0px)' }]);
    assert.equal(anim.options.duration, 150);
    // A window resize only takes the new place.
    window.dispatchEvent(new window.Event('resize'));
    state.top = 700;
    await act(async () => frames(3));
    assert.equal(state.animations.length, 1);
    await act(async () => root.unmount());
  } finally {
    await cleanup();
  }
});

test('reduced motion: the toast takes its new place at once', async () => {
  const { state } = setupDom({ reduced: true });
  const { mod, cleanup } = await loadUndoToast();
  const root = createRoot(document.getElementById('root'));
  try {
    await act(async () => root.render(React.createElement(mod.UndoToast, { toast: { message: 'Deleted page 2', onUndo() {} }, onDismiss() {} })));
    await act(async () => frames(3));
    state.top = 813;
    await act(async () => frames(3));
    assert.equal(state.animations.length, 0);
    await act(async () => root.unmount());
  } finally {
    await cleanup();
  }
});
