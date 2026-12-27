// KAL-863 (Codex browser run, Dec 2): on a mouse close the Pages panel's box
// grew by the band's 41px on the first frame, because the one-row band left
// the layout while the panel still slid away. The leaving panel keeps the
// height it had until its slide ends, and a panel that turns back mid-slide
// fills its column again. Mounted in jsdom with the same two-commit close as
// PDFSidebar: the close unmounts the panel, a layout effect sets panelLeaving
// and the panel is drawn again for its slide, all before one paint.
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

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const fileUrl = (rel) => JSON.stringify(pathToFileURL(path.join(repoRoot, rel)).href);

// RailFootFlip.jsx holds no JSX; node only refuses its extension. A copy with
// its imports pointed at the real files (and the one React) loads as is.
async function loadRailFootFlip() {
  const source = (await readFile(path.join(repoRoot, 'src/sidebar/RailFootFlip.jsx'), 'utf8'))
    .replace("from 'react';", `from ${JSON.stringify(pathToFileURL(require.resolve('react')).href)};`)
    .replace("from '../surveyRailMorph.js';", `from ${fileUrl('src/surveyRailMorph.js')};`)
    .replace("from './railFootFlip.js';", `from ${fileUrl('src/sidebar/railFootFlip.js')};`);
  const dir = await mkdtemp(path.join(tmpdir(), 'rail-panel-height-'));
  const modulePath = path.join(dir, 'RailFootFlip.mjs');
  await writeFile(modulePath, source);
  return { mod: await import(pathToFileURL(modulePath).href), cleanup: () => rm(dir, { recursive: true, force: true }) };
}

const rect = (top, height, width = 260) => ({
  x: 48, y: top, left: 48, top, right: 48 + width, bottom: top + height, width, height, toJSON() { return this; },
});

test('the leaving panel holds its pre-close height, and a reopen lets it go', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // Open, the band takes 41px under the panel; closed, the panel's column
  // would fill the whole 731px unless its own height is set.
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.classList.contains('left-rail__panel')) {
      const h = Number.parseFloat(this.style.height);
      return rect(69, Number.isFinite(h) ? h : (document.querySelector('[data-presence-footer="expanded"]') ? 690 : 731));
    }
    return rect(0, 0, 0);
  };

  // Your picture and History: a stack in the rail while closed, one row while open.
  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() { return { collapsed: 81, expanded: 41 }[this.getAttribute('data-presence-footer')] || 0; },
  });

  const loaded = await loadRailFootFlip();
  const RailFootFlip = loaded.mod.default;
  const h = React.createElement;
  let setCollapsed = null;
  function Harness() {
    const rootRef = React.useRef(null);
    const [collapsed, setC] = React.useState(false);
    const [leaving, setLeaving] = React.useState(false);
    setCollapsed = setC;
    const wasOpen = React.useRef(!collapsed);
    React.useLayoutEffect(() => {
      if (!collapsed) { wasOpen.current = true; setLeaving(false); return; }
      if (wasOpen.current) { wasOpen.current = false; setLeaving(true); }
    }, [collapsed]);
    return h('div', { ref: rootRef, className: 'left-rail' },
      h(RailFootFlip, { watch: collapsed, enabled: true, rootRef, railWidth: 48 }),
      (!collapsed || leaving) && h('div', { className: `left-rail__panel${collapsed ? ' is-leaving' : ''}` }),
      h('div', { 'data-presence-footer': collapsed ? 'collapsed' : 'expanded' }),
    );
  }

  const root = createRoot(document.getElementById('root'));
  try {
    await act(async () => root.render(h(Harness)));
    const panelHeight = () => document.querySelector('.left-rail__panel').getBoundingClientRect().height;
    assert.equal(panelHeight(), 690);
    assert.equal(document.querySelector('.left-rail__panel').style.height, '', 'an open panel fills its column');

    await act(async () => setCollapsed(true));
    const leavingPanel = document.querySelector('.left-rail__panel.is-leaving');
    assert.ok(leavingPanel, 'the panel is drawn again for its slide');
    assert.equal(leavingPanel.style.height, '690px', 'it keeps its pre-close height');
    assert.equal(panelHeight(), 690);

    // Turned back mid-slide: the same panel, its band back, its column again.
    await act(async () => setCollapsed(false));
    const reopened = document.querySelector('.left-rail__panel');
    assert.equal(reopened, leavingPanel);
    assert.equal(reopened.style.height, '', 'a reopened panel fills its column again');
    assert.equal(panelHeight(), 690);
    // Owner 2026-12-27: the rail's icons must not shift when a panel opens.
    // The buttons over the foot keep the room the taller stack had.
    assert.equal(document.querySelector('.left-rail').style.getPropertyValue('--rail-foot-hold'), '40px');
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    await loaded.cleanup();
  }
});
