// Owner 2026-12-02 ("nothing should get pushed or shoved abruptly"): the phone
// tool settings strip slides down from under the header when a tool that has
// one is picked, slides back up when it goes, and crossfades when the tool
// changes (MobileStripPresence.jsx + mobilePdfViewer.css). Mounted checks:
//   - a strip that appears is marked data-strip-motion="enter";
//   - a strip that goes stays as an inert ghost (data-strip-ghost="exit"),
//     no longer counted as a tool strip, then is removed;
//   - a tool change keeps the old strip as a "swap" ghost over the new one,
//     both when React swaps the node and when it reuses it;
//   - reduced motion: no marks and no ghosts.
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
const reactUrl = pathToFileURL(require.resolve('react')).href;
const jsxRuntimeUrl = pathToFileURL(require.resolve('react/jsx-runtime')).href;
const motionUrl = pathToFileURL(path.join(repoRoot, 'src/utils/motion.js')).href;

async function loadPresence() {
  const file = path.join(repoRoot, 'src/mobile/MobileStripPresence.jsx');
  let source = (await readFile(file, 'utf8'))
    .replace("from 'react';", `from ${JSON.stringify(reactUrl)};`)
    .replace("from '../utils/motion.js';", `from ${JSON.stringify(motionUrl)};`);
  const out = await transformWithOxc(source, file, { lang: 'jsx' });
  source = out.code.replaceAll('"react/jsx-runtime"', JSON.stringify(jsxRuntimeUrl));
  const dir = await mkdtemp(path.join(tmpdir(), 'strip-presence-test-'));
  const modulePath = path.join(dir, 'MobileStripPresence.mjs');
  await writeFile(modulePath, source);
  return { mod: await import(pathToFileURL(modulePath).href), cleanup: () => rm(dir, { recursive: true, force: true }) };
}

function setupDom({ reduced = false } = {}) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  dom.window.matchMedia = (q) => ({ matches: reduced && q === '(prefers-reduced-motion: reduce)', addEventListener() {}, removeEventListener() {} });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return dom;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Stands in for MobileToolProperties: no strip for Pan; the pen strip is a
// bare div, the rect strip sits in a fragment (React swaps the node), and the
// highlighter reuses the pen's node with a new label.
function FakeProperties({ api }) {
  const tool = api.activeTool;
  if (tool === 'pan') return null;
  const strip = React.createElement('div', {
    className: 'mobile-pdf-properties',
    'data-mobile-tool-properties': 'true',
    'aria-label': `${tool} settings`,
  }, React.createElement('button', { type: 'button' }, tool));
  return tool === 'rect' ? React.createElement(React.Fragment, null, strip, React.createElement('span', null)) : strip;
}

test('stripMotionKey / resolveStripTransition', async () => {
  setupDom();
  const { mod, cleanup } = await loadPresence();
  try {
    assert.equal(mod.stripMotionKey(null), '');
    assert.notEqual(mod.stripMotionKey({ activeTool: 'pen' }), mod.stripMotionKey({ activeTool: 'rect' }));
    assert.equal(mod.stripMotionKey({ activeTool: 'select', contextTool: 'pen' }), mod.stripMotionKey({ activeTool: 'pen' }));
    const a = {}; const b = {};
    assert.equal(mod.resolveStripTransition({ before: null, after: a }), 'enter');
    assert.equal(mod.resolveStripTransition({ before: a, after: null }), 'exit');
    assert.equal(mod.resolveStripTransition({ before: a, after: b }), 'swap');
    assert.equal(mod.resolveStripTransition({ before: a, after: a, beforeLabel: 'x', afterLabel: 'y' }), 'swap');
    assert.equal(mod.resolveStripTransition({ before: a, after: a, beforeLabel: 'x', afterLabel: 'x' }), null);
  } finally {
    await cleanup();
  }
});

test('the strip slides in, crossfades on a tool change and leaves as an inert ghost', async () => {
  setupDom();
  const { mod, cleanup } = await loadPresence();
  const Presence = mod.default;
  const root = createRoot(document.getElementById('root'));
  const show = (activeTool) => {
    const api = { activeTool };
    return act(async () => root.render(React.createElement(Presence, { api }, React.createElement(FakeProperties, { api }))));
  };
  const live = () => document.querySelector('.mobile-pdf-properties-host > [data-mobile-tool-properties]');
  const ghosts = () => document.querySelectorAll('.mobile-pdf-properties-ghosts > *');
  try {
    await show('pan');
    assert.equal(live(), null);
    await show('pen');
    assert.equal(live().getAttribute('data-strip-motion'), 'enter', 'a new strip slides in');
    assert.equal(ghosts().length, 0);

    // Same node reused (pen -> highlighter): the old picture fades over it.
    const penNode = live();
    await show('highlighter');
    assert.equal(live(), penNode, 'React reused the node');
    assert.equal(ghosts().length, 1);
    assert.equal(ghosts()[0].getAttribute('data-strip-ghost'), 'swap');
    assert.equal(ghosts()[0].getAttribute('aria-label'), 'pen settings', 'the ghost shows the old tool');
    assert.equal(live().hasAttribute('data-strip-motion'), false, 'a swap does not slide');

    // Node swapped (highlighter -> rect, a fragment root).
    await show('rect');
    assert.equal(live().getAttribute('aria-label'), 'rect settings');
    assert.equal(ghosts().length, 1, 'one ghost at a time');
    assert.equal(ghosts()[0].getAttribute('aria-label'), 'highlighter settings');

    // Leaving: the strip stays as an exit ghost, not counted as a tool strip.
    await show('pan');
    assert.equal(live(), null);
    assert.equal(ghosts().length, 1);
    const ghost = ghosts()[0];
    assert.equal(ghost.getAttribute('data-strip-ghost'), 'exit');
    assert.equal(ghost.hasAttribute('data-mobile-tool-properties'), false);
    assert.equal(document.querySelector('[data-mobile-tool-properties]'), null, 'the space chip / viewer stop counting it');
    assert.equal(ghost.getAttribute('aria-hidden'), 'true');
    assert.equal(ghost.inert, true);
    await act(async () => { await wait(260); });
    assert.equal(ghosts().length, 0, 'gone after the exit');
  } finally {
    await act(async () => root.unmount());
    await cleanup();
  }
});

test('reduced motion: the strip changes at once, with no ghost and no slide', async () => {
  setupDom({ reduced: true });
  const { mod, cleanup } = await loadPresence();
  const Presence = mod.default;
  const root = createRoot(document.getElementById('root'));
  const show = (activeTool) => {
    const api = { activeTool };
    return act(async () => root.render(React.createElement(Presence, { api }, React.createElement(FakeProperties, { api }))));
  };
  try {
    await show('pan');
    await show('pen');
    assert.equal(document.querySelector('[data-strip-motion]'), null);
    await show('rect');
    await show('pan');
    assert.equal(document.querySelectorAll('.mobile-pdf-properties-ghosts > *').length, 0);
  } finally {
    await act(async () => root.unmount());
    await cleanup();
  }
});
