// KAL-863, review of #1990 (Expander, phone Templates fold):
//   - a section mounted closed (every folded category) arms no unmount timer:
//     there is nothing on the page to remove;
//   - reduced motion (--motion-collapse is 0ms) opens and closes in the same
//     render: no folded-style read before opening, and closing removes the
//     section at once instead of after a timer.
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
import { MOTION_MS } from '../src/utils/motion.js';

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const reactUrl = pathToFileURL(require.resolve('react')).href;
const jsxRuntimeUrl = pathToFileURL(require.resolve('react/jsx-runtime')).href;
const motionUrl = pathToFileURL(path.join(repoRoot, 'src/utils/motion.js')).href;

async function loadExpander() {
  const file = path.join(repoRoot, 'src/components/Expander.jsx');
  let source = (await readFile(file, 'utf8'))
    .replace("import './Expander.css';", '')
    .replace("from 'react';", `from ${JSON.stringify(reactUrl)};`)
    .replace("from '../utils/motion.js';", `from ${JSON.stringify(motionUrl)};`);
  const out = await transformWithOxc(source, file, { lang: 'jsx' });
  source = out.code.replaceAll('"react/jsx-runtime"', JSON.stringify(jsxRuntimeUrl));
  const dir = await mkdtemp(path.join(tmpdir(), 'expander-review-test-'));
  const modulePath = path.join(dir, 'Expander.mjs');
  await writeFile(modulePath, source);
  return { Expander: (await import(pathToFileURL(modulePath).href)).default, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

function setupDom({ reduced = false } = {}) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  dom.window.matchMedia = (q) => ({ matches: reduced && q === '(prefers-reduced-motion: reduce)', addEventListener() {}, removeEventListener() {} });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const reads = [];
  globalThis.getComputedStyle = (el) => {
    reads.push({ open: el.hasAttribute('data-open') });
    return dom.window.getComputedStyle(el);
  };
  return { reads };
}

async function mount(Expander, open) {
  const root = createRoot(document.getElementById('root'));
  const render = (value) => act(() => root.render(
    React.createElement(Expander, { open: value }, React.createElement('div', { className: 'body' }, 'Checklist')),
  ));
  await render(open);
  return { root, render, section: () => document.querySelector('.expander') };
}

test('a section mounted closed arms no unmount timer', async () => {
  setupDom();
  const { Expander, cleanup } = await loadExpander();
  const realSetTimeout = globalThis.setTimeout;
  const armed = [];
  globalThis.setTimeout = (fn, ms, ...rest) => {
    if (ms === MOTION_MS.collapse) armed.push(ms);
    return realSetTimeout(fn, ms, ...rest);
  };
  try {
    const { root, render, section } = await mount(Expander, false);
    assert.equal(section(), null);
    assert.deepEqual(armed, [], 'nothing to fold away, so no timer');
    // A real close still waits for the fold.
    await render(true);
    await render(false);
    assert.deepEqual(armed, [MOTION_MS.collapse]);
    await act(() => root.unmount());
  } finally {
    globalThis.setTimeout = realSetTimeout;
    await cleanup();
  }
});

test('reduced motion: opening needs no folded-style read', async () => {
  const { reads } = setupDom({ reduced: true });
  const { Expander, cleanup } = await loadExpander();
  try {
    const { root, render, section } = await mount(Expander, false);
    await render(true);
    assert.ok(section()?.hasAttribute('data-open'), 'open');
    assert.equal(section().hasAttribute('inert'), false);
    assert.deepEqual(reads, [], 'no style read: there is no grow to start');
    await act(() => root.unmount());
  } finally {
    await cleanup();
  }
});

test('reduced motion: closing removes the section in the closing render', async () => {
  setupDom({ reduced: true });
  const { Expander, cleanup } = await loadExpander();
  try {
    const { root, render, section } = await mount(Expander, true);
    await render(false);
    assert.equal(section(), null, 'gone without waiting for a timer');
    await render(true);
    assert.ok(section()?.hasAttribute('data-open'), 'and opens again');
    await act(() => root.unmount());
  } finally {
    await cleanup();
  }
});
