// KAL-863 desktop sweep: hiding the pinned tools adds a "Show pinned tools"
// button to the left rail's foot, and showing them takes it away. Measured
// at 1440: Toolbars and Keyboard shortcuts jumped 40 px in one frame. The
// foot's glide (RailFootFlip) now also watches that button (`also`): the
// others glide aside, the button that arrives fades in, and the panel's
// band is left alone (it only follows `watch`, the panel open / shut).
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
const url = (p) => JSON.stringify(pathToFileURL(path.join(repoRoot, p)).href);

async function loadRailFootFlip() {
  const file = path.join(repoRoot, 'src/sidebar/RailFootFlip.jsx');
  let source = (await readFile(file, 'utf8'))
    .replace("from 'react';", `from ${JSON.stringify(pathToFileURL(require.resolve('react')).href)};`)
    .replace("from '../surveyRailMorph.js';", `from ${url('src/surveyRailMorph.js')};`)
    .replace("from './railFootFlip.js';", `from ${url('src/sidebar/railFootFlip.js')};`);
  const out = await transformWithOxc(source, file, { lang: 'jsx' });
  source = out.code.replaceAll('"react/jsx-runtime"', JSON.stringify(pathToFileURL(require.resolve('react/jsx-runtime')).href));
  const dir = await mkdtemp(path.join(tmpdir(), 'rail-foot-flip-'));
  const modulePath = path.join(dir, 'RailFootFlip.mjs');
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
  const animations = [];
  // jsdom lays nothing out: each foot button reports a top from its order in
  // the foot (40 px a row), as the real column does.
  dom.window.HTMLElement.prototype.getBoundingClientRect = function rect() {
    const flip = this.getAttribute('data-rail-flip');
    if (!flip) return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    const index = [...this.parentNode.children].indexOf(this);
    const top = 600 + index * 40;
    return { left: 8, top, width: 32, height: 40, right: 40, bottom: top + 40 };
  };
  dom.window.HTMLElement.prototype.animate = function animate(frames, options) {
    animations.push({ node: this.getAttribute('data-rail-flip') || this.getAttribute('data-presence-footer'), frames, options });
    return { cancel() {}, finished: Promise.resolve() };
  };
  dom.window.HTMLElement.prototype.getAnimations = () => [];
  return { dom, animations };
}

function Foot({ RailFootFlip, collapsed, pins, rootRef }) {
  const h = React.createElement;
  return h('div', { ref: rootRef },
    h('div', null,
      pins ? h('button', { 'data-rail-flip': 'pins' }) : null,
      h('button', { 'data-rail-flip': 'toolbars' }),
      h('button', { 'data-rail-flip': 'shortcuts' })),
    collapsed ? null : h('div', { 'data-presence-footer': 'expanded' }),
    h(RailFootFlip, { watch: collapsed, also: pins, enabled: true, rootRef, railWidth: 48 }));
}

async function mount(RailFootFlip, props) {
  const root = createRoot(document.getElementById('root'));
  const rootRef = React.createRef();
  const render = (next) => act(async () => root.render(React.createElement(Foot, { RailFootFlip, rootRef, ...next })));
  await render(props);
  return { render, unmount: () => act(async () => root.unmount()) };
}

test('the Show pinned tools button arriving: the others glide down to make room, it fades in', async () => {
  const { animations } = setupDom();
  const { mod, cleanup } = await loadRailFootFlip();
  try {
    const foot = await mount(mod.default, { collapsed: true, pins: false });
    await foot.render({ collapsed: true, pins: true });
    const byNode = Object.fromEntries(animations.map((a) => [a.node, a]));
    // Pins took the first row: Toolbars and Shortcuts were 40 px higher.
    assert.deepEqual(byNode.toolbars.frames, [{ transform: 'translate(0px, -40px)' }, { transform: 'translate(0px, 0px)' }]);
    assert.deepEqual(byNode.shortcuts.frames, [{ transform: 'translate(0px, -40px)' }, { transform: 'translate(0px, 0px)' }]);
    assert.deepEqual(byNode.pins.frames, [{ opacity: 0 }, { opacity: 1 }]);
    assert.equal(byNode.pins.options.duration, 200);
    await foot.unmount();
  } finally {
    await cleanup();
  }
});

test('the button leaving: the others glide back; with a panel open its band is not re-drawn', async () => {
  const { animations } = setupDom();
  const { mod, cleanup } = await loadRailFootFlip();
  try {
    const foot = await mount(mod.default, { collapsed: false, pins: true });
    await foot.render({ collapsed: false, pins: false });
    assert.deepEqual(animations.map((a) => a.node).sort(), ['shortcuts', 'toolbars']);
    assert.deepEqual(animations[0].frames[0], { transform: 'translate(0px, 40px)' });
    await foot.unmount();
  } finally {
    await cleanup();
  }
});

test('a panel opening still fades nothing in that was only moved, and reduced motion draws nothing', async () => {
  let { animations } = setupDom();
  const { mod, cleanup } = await loadRailFootFlip();
  try {
    let foot = await mount(mod.default, { collapsed: true, pins: false });
    await foot.render({ collapsed: false, pins: false });
    assert.ok(animations.every((a) => !(a.frames[0].opacity === 0 && a.frames[0].transform === undefined)), 'no bare fade on a panel change');
    await foot.unmount();
    ({ animations } = setupDom({ reduced: true }));
    foot = await mount(mod.default, { collapsed: true, pins: false });
    await foot.render({ collapsed: true, pins: true });
    assert.equal(animations.length, 0);
    await foot.unmount();
  } finally {
    await cleanup();
  }
});
