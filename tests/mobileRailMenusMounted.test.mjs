import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createServer } from 'vite';
import { shareMenuRows } from '../src/utils/shareMenuRows.js';

test('phone rail menus', async (t) => {
  const { window } = new JSDOM('<main></main>', { url: 'http://localhost/', pretendToBeVisual: true });
  const globals = ['window', 'document', 'HTMLElement', 'Node', 'Element', 'CustomEvent', 'MutationObserver', 'localStorage',
    'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT'];
  for (const key of globals) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, key);
    const value = key === 'IS_REACT_ACT_ENVIRONMENT' ? true : window[key];
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    t.after(() => prev ? Object.defineProperty(globalThis, key, prev) : delete globalThis[key]);
  }
  // JSDOM has no layout. Stand in for the rail edge and the rendered menu heights.
  window.HTMLElement.prototype.getClientRects = () => [{ width: 28, height: 28 }];
  Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', {
    get() {
      return Math.min(364, window.innerHeight - 77 - 62);
    },
  });
  const { createRoot } = await import('react-dom/client');
  const server = await createServer({
    configFile: false, envDir: false, appType: 'custom',
    server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true },
  });
  const root = createRoot(document.querySelector('main'));
  try {
    const { MobilePdfViewerToolRail } = await server.ssrLoadModule('/src/mobile/MobilePdfViewerChrome.jsx');
    localStorage.setItem('survey.flag.share-export-one', '1');
    localStorage.setItem('survey.flag.viewer-share', '1');
    localStorage.setItem('survey.flag.hide-marks', '0');
    await act(async () => root.render(React.createElement(MobilePdfViewerToolRail, {
      shareRows: shareMenuRows({ share() {}, exportPdf() {}, exportXfdf() {}, exportZip() {}, pdfTools() {} }),
      bottomToolbarApi: { exportAnnotatedPdf() {}, exportReviewBundle() {}, exportXfdf() {} },
    })));
    const rail = document.querySelector('.mobile-pdf-tools');
    rail.getBoundingClientRect = () => ({ top: 34 });
    rail.style.paddingTop = '43px';
    const key = (name) => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    const more = rail.querySelector('button[aria-label="More document options"]');
    const share = rail.querySelector('button[aria-label="Share or export"]');
    await t.test('More traverses every enabled action and restores focus after Escape from Save log', async () => {
      window.innerHeight = 319;
      more.getBoundingClientRect = () => ({ bottom: 176 });
      more.focus();
      key('Enter');
      await act(async () => more.click());
      const group = rail.querySelector('[role="group"][aria-label="More document options"]');
      assert.equal(group.style.getPropertyValue('--rail-menu-bottom'), '62px');
      const menu = group.querySelector('[role="menu"]');
      assert.ok(menu);
      assert.equal(menu.querySelectorAll('[role="menuitemradio"]').length, 2);
      assert.ok(document.activeElement === menu.querySelector('[aria-checked="true"]'));
      const actions = [...group.querySelectorAll('button:enabled')];
      assert.equal(actions.length, 4);
      assert.match(actions.at(-1).textContent, /Save log/);
      key('Home');
      for (const action of actions) {
        assert.ok(document.activeElement === action, 'ArrowDown should reach ' + action.textContent);
        key('ArrowDown');
      }
      assert.ok(document.activeElement === actions[0]);
      assert.ok(actions.every((action) => menu.contains(action) && action.getAttribute('role')?.startsWith('menuitem')));
      group.getBoundingClientRect = () => ({ top: 77, bottom: 257 });
      actions.at(-1).getBoundingClientRect = () => ({ top: 246, bottom: 290 });
      key('End');
      assert.ok(document.activeElement === actions.at(-1));
      assert.equal(group.scrollTop, 33, 'reveal the last item inside the menu without moving the document');
      menu.querySelector('button').getBoundingClientRect = () => ({ top: 44, bottom: 88 });
      key('ArrowDown');
      assert.ok(document.activeElement === menu.querySelector('button'));
      assert.equal(group.scrollTop, 0);
      key('End');
      assert.ok(document.activeElement === actions.at(-1));
      await act(async () => key('Escape'));
      assert.ok(document.activeElement === more);
      assert.equal(more.getAttribute('aria-expanded'), 'false');
    });
    await t.test('Share opens a drawer with the web menu\'s rows, and Escape gives focus back', async () => {
      share.focus();
      key('Enter');
      await act(async () => share.click());
      const sheet = document.querySelector('[data-share-sheet]');
      assert.equal(sheet.getAttribute('role'), 'dialog');
      assert.deepEqual([...sheet.querySelectorAll('[role="menuitem"]')].map((row) => row.getAttribute('aria-label')),
        ['Invite people or copy link…', 'Export PDF…', 'Export annotations (XFDF)', 'Export review package (ZIP)', 'PDF tools…']);
      assert.ok(![...rail.querySelectorAll('.is-more button')].some((button) => button.textContent.includes('PDF tools')), 'one place for PDF tools');
      assert.ok(sheet.contains(document.activeElement));
      await act(async () => key('Escape'));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
      assert.equal(document.querySelector('[data-share-sheet]'), null);
      assert.ok(document.activeElement === share);
    });
  } finally {
    await act(async () => root.unmount());
    await server.close();
    window.close();
  }
});
