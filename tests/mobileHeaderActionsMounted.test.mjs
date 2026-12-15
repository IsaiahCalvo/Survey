import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createServer } from 'vite';
import { OPEN_VIEWER_SHARE_EVENT } from '../src/utils/viewerShare.js';

test('phone document header', async (t) => {
  const { window } = new JSDOM('<main></main>', { url: 'http://localhost/', pretendToBeVisual: true });
  for (const key of ['window', 'document', 'HTMLElement', 'Node', 'Element', 'CustomEvent', 'localStorage']) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import('react-dom/client');
  const vite = await createServer({
    configFile: false, envDir: false, appType: 'custom',
    server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true },
  });
  const root = createRoot(document.querySelector('main'));
  try {
    const { MobilePdfViewerHeader } = await vite.ssrLoadModule('/src/mobile/MobilePdfViewerChrome.jsx');
    const render = (props) => act(async () => root.render(React.createElement(MobilePdfViewerHeader, props)));
    const byName = (label) => document.querySelector('[aria-label="' + label + '"]');

    await t.test('a guest or local file keeps Export without a Share button that does nothing', async () => {
      localStorage.setItem('survey.flag.viewer-share', '1');
      localStorage.setItem('survey.flag.share-export-one', '0');
      await render({ canShare: false, bottomToolbarApi: { exportAnnotatedPdf() {} } });
      assert.equal(byName('Export').disabled, false);
      assert.equal(Boolean(byName('Share')), false);
    });

    await t.test('a saved document can share and the combined menu never duplicates Share', async () => {
      localStorage.setItem('survey.flag.viewer-share', '1');
      localStorage.setItem('survey.flag.share-export-one', '0');
      let opened = 0;
      window.addEventListener(OPEN_VIEWER_SHARE_EVENT, () => opened++);
      await render({ key: 'saved', canShare: true });
      await act(async () => byName('Share').click());
      assert.equal(opened, 1);
      localStorage.setItem('survey.flag.share-export-one', '1');
      await render({ key: 'combined', canShare: true });
      assert.equal(byName('Share'), null);
      assert.equal(byName('Export'), null);
    });

    await t.test('reserve both page numbers on long plans without widening the usual header', async () => {
      for (const total of [999, 1000, 10999, 12]) {
        await render({ bottomToolbarApi: { numPages: total } });
        const pill = byName('Jump to page').closest('.mobile-pdf-header__page-pill');
        assert.equal(pill.classList.contains('is-long'), total >= 1000);
        assert.equal(pill.style.getPropertyValue('--mobile-page-digits'), String(total).length.toString());
      }
      const css = readFileSync(new URL('../src/mobile/mobilePdfViewer.css', import.meta.url), 'utf8');
      const rule = css.match(/\.mobile-pdf-header__page-pill\.is-long\s*\{([^}]+)\}/)[1];
      assert.match(rule, /--mobile-page-input-w: calc\(var\(--mobile-page-digits\) \* var\(--mobile-page-digit-w\)/);
      assert.match(rule, /--mobile-page-pill-w: max\(var\(--mobile-page-menu-w\), calc\(2 \* var\(--mobile-page-input-w\) \+ var\(--mobile-page-pill-chrome\) \+ 12px\)\)/);
    });

    await t.test('Jump to page allows all digits of a four-digit page number', async () => {
      let submitted;
      await render({ key: 'page', bottomToolbarApi: {
        numPages: 1500, pageNum: 1,
        handlePageInputKeyDown(event) { submitted = event.target.value; },
      } });
      await act(async () => byName('Jump to page').click());
      const input = byName('Page number');
      assert.ok(input.maxLength < 0 || input.maxLength >= 4, 'must allow typing 1234');
      input.value = '1234';
      await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, key: 'Enter' })));
      assert.equal(submitted, '1234');
    });
  } finally {
    await act(async () => root.unmount());
    await vite.close();
    window.close();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
