// Owner 2026-12-02 ("nothing should get pushed or shoved abruptly"): on the
// phone Templates editor only one category is open at a time, so opening B
// closes A in the same tap. A's checklist used to vanish and B's appear in
// one frame, so every row below jumped twice. Both now fold (Expander) on
// --motion-collapse, and the chevron turns on the same clock. Mounted checks:
//   - opening draws the folded section first and reads its style before
//     data-open lands, so the grow always has a start (it used to wait two
//     frames, and on a busy page React drew "mounted" and "open" together);
//   - closing drops data-open at once, keeps the section (inert) while it
//     folds, then removes it; reduced motion removes it at once;
//   - opening again while it folds shut turns it back without a remount.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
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
const reactUrl = pathToFileURL(require.resolve('react')).href;
const jsxRuntimeUrl = pathToFileURL(require.resolve('react/jsx-runtime')).href;
const motionUrl = pathToFileURL(path.join(repoRoot, 'src/utils/motion.js')).href;
const read = (p) => readFileSync(path.join(repoRoot, p), 'utf8');

async function loadExpander() {
  const file = path.join(repoRoot, 'src/components/Expander.jsx');
  let source = (await readFile(file, 'utf8'))
    .replace("import './Expander.css';", '')
    .replace("from 'react';", `from ${JSON.stringify(reactUrl)};`)
    .replace("from '../utils/motion.js';", `from ${JSON.stringify(motionUrl)};`);
  const out = await transformWithOxc(source, file, { lang: 'jsx' });
  source = out.code.replaceAll('"react/jsx-runtime"', JSON.stringify(jsxRuntimeUrl));
  const dir = await mkdtemp(path.join(tmpdir(), 'expander-test-'));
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
  // Record what the section looked like each time its style was read.
  const reads = [];
  globalThis.getComputedStyle = (el) => {
    reads.push({ open: el.hasAttribute('data-open'), inert: el.hasAttribute('inert') });
    return dom.window.getComputedStyle(el);
  };
  return { dom, reads };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function mount(Expander, open) {
  const root = createRoot(document.getElementById('root'));
  const render = (value) => act(() => root.render(
    React.createElement(Expander, { open: value }, React.createElement('div', { className: 'body' }, 'Checklist')),
  ));
  await render(open);
  return { root, render, section: () => document.querySelector('.expander') };
}

test('opening draws the fold first, then opens it in the same commit', async () => {
  const { reads } = setupDom();
  const { Expander, cleanup } = await loadExpander();
  try {
    const { root, render, section } = await mount(Expander, false);
    assert.equal(section(), null, 'closed: nothing in the page');
    await render(true);
    assert.ok(section(), 'open: the section is in the page');
    assert.ok(section().hasAttribute('data-open'), 'and opened');
    assert.equal(reads.length, 1, 'its folded style was read once');
    assert.deepEqual(reads[0], { open: false, inert: true }, 'while it was still folded');
    await act(() => root.unmount());
  } finally {
    await cleanup();
  }
});

test('closing folds it shut, inert, then removes it after --motion-collapse', async () => {
  setupDom();
  const { Expander, cleanup } = await loadExpander();
  try {
    const { root, render, section } = await mount(Expander, true);
    assert.ok(section().hasAttribute('data-open'), 'mounted open: open at once, no grow');
    await render(false);
    assert.ok(section(), 'still drawn while it folds');
    assert.equal(section().hasAttribute('data-open'), false, 'folding from the closing render on');
    assert.ok(section().hasAttribute('inert'), 'takes no focus while it folds');
    await act(() => wait(150));
    assert.ok(section(), 'halfway through --motion-collapse (300ms) it is still there');
    await act(() => wait(220));
    assert.equal(section(), null, 'gone once folded');
    await act(() => root.unmount());
  } finally {
    await cleanup();
  }
});

test('opening again while it folds shut turns it back in place', async () => {
  setupDom();
  const { Expander, cleanup } = await loadExpander();
  try {
    const { root, render, section } = await mount(Expander, true);
    const node = section();
    await render(false);
    await act(() => wait(100));
    await render(true);
    assert.equal(section(), node, 'the same section, not a new one');
    assert.ok(section().hasAttribute('data-open'));
    await act(() => wait(400));
    assert.equal(section(), node, 'and the old close timer does not remove it');
    await act(() => root.unmount());
  } finally {
    await cleanup();
  }
});

test('reduced motion: closing removes it at once', async () => {
  setupDom({ reduced: true });
  const { Expander, cleanup } = await loadExpander();
  try {
    const { root, render, section } = await mount(Expander, true);
    await render(false);
    await act(() => wait(5));
    assert.equal(section(), null);
    await act(() => root.unmount());
  } finally {
    await cleanup();
  }
});

test('phone Templates: a category checklist folds, and its chevron turns with it', () => {
  const editor = read('src/home/TemplatesEditor.jsx');
  assert.match(editor, /<Expander open=\{open\}>\s*<div className="templates-mobile-items">/);
  assert.doesNotMatch(editor, /\{open \? \(\s*<div className="templates-mobile-items">/);
  const css = read('src/home/hub.css');
  // Keep the hit area stationary beside the drag grip and editable name.
  assert.match(css, /\.templates-mobile-category-toggle\.open > svg \{[^}]*transform: rotate\(90deg\)/);
  assert.doesNotMatch(css, /\.templates-mobile-category-toggle\.open \{[^}]*transform:\s*rotate/);
  assert.match(css, /\.templates-mobile-category-toggle > svg \{[^}]*transform var\(--motion-collapse\) var\(--ease-glide\)/);
});
