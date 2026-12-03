// KAL-863, review of #1990 (pre-existing): a modal phone sheet sliding away
// after a close stayed a live modal for the viewer's key gate, so Ctrl/Cmd+=
// and every other viewer shortcut was swallowed for the whole ~250ms slide.
// The closing sheet is now aria-hidden and inert while it slides, which the
// gate already skips ("Only a closing / hidden / inert exit copy is
// ignored"), and goes back to normal if the close is taken back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', { pretendToBeVisual: true, url: 'http://localhost/' });
dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.MutationObserver ??= dom.window.MutationObserver;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
globalThis.navigator ??= dom.window.navigator;
globalThis.requestAnimationFrame ??= (fn) => setTimeout(() => fn(Date.now()), 16);
globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { useMobileSheetMotion, SHEET_CLOSE_UNMOUNT_MS } = await import('../src/mobile/useMobileSheetMotion.js');

// The viewer's open-modal test, as PDFViewer.jsx's keyboard handler runs it.
const pdfViewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
test('the viewer key gate skips a closing / hidden / inert modal', () => {
  assert.match(pdfViewer, /!d\.closest\('\[data-motion-state="closing"\], \[aria-hidden="true"\], \[inert\]'\)/);
});
const liveModalBlocksKeys = () => [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')]
  .some((d) => !d.closest('[data-motion-state="closing"], [aria-hidden="true"], [inert]'));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a modal phone sheet stops holding the viewer keys as soon as it starts to slide away', async () => {
  let api = null;
  let closed = 0;
  function Sheet() {
    const motion = useMobileSheetMotion(() => { closed += 1; }, { open: true });
    api = motion;
    return React.createElement('section', {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Color picker',
      ...motion.sheetProps,
      style: motion.motionStyle,
    }, React.createElement('button', { type: 'button' }, 'Done'));
  }
  const root = createRoot(document.getElementById('root'));
  try {
    await act(() => root.render(React.createElement(Sheet)));
    await act(() => wait(40));
    const sheet = document.querySelector('[role="dialog"]');
    assert.equal(liveModalBlocksKeys(), true, 'open: the sheet owns the keys');
    assert.equal(sheet.hasAttribute('aria-hidden'), false);
    assert.equal(sheet.hasAttribute('inert'), false);

    await act(() => api.requestClose());
    assert.equal(api.closing, true, 'sliding away');
    assert.ok(document.querySelector('[role="dialog"]'), 'still on the page for the slide');
    assert.equal(sheet.getAttribute('aria-hidden'), 'true');
    assert.equal(sheet.hasAttribute('inert'), true);
    assert.equal(liveModalBlocksKeys(), false, 'Ctrl/Cmd+= reaches the viewer during the slide');

    await act(() => wait(SHEET_CLOSE_UNMOUNT_MS + 40));
    assert.equal(closed, 1, 'the real close fires after the slide');
    assert.equal(api.closing, false);
    assert.equal(sheet.hasAttribute('aria-hidden'), false, 'not left hidden once the close is done');
    assert.equal(sheet.hasAttribute('inert'), false);
  } finally {
    await act(() => root.unmount());
  }
});
