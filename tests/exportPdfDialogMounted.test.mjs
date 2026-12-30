import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createServer } from 'vite';

test('PowerPoint uses flattened marks unless Plain is selected', async () => {
  const dom = new JSDOM('<div id="root"></div>', {
    pretendToBeVisual: true,
    url: 'http://localhost/',
  });
  const { window } = dom;
  Object.assign(globalThis, {
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    Element: window.Element,
    NodeFilter: window.NodeFilter,
    CustomEvent: window.CustomEvent,
    MutationObserver: window.MutationObserver,
    getComputedStyle: window.getComputedStyle,
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const vite = await createServer({
    configFile: false,
    appType: 'custom',
    envDir: false,
    server: { middlewareMode: true, hmr: false },
  });
  const root = createRoot(document.getElementById('root'));
  try {
    const { default: ExportPdfDialog } = await vite.ssrLoadModule('/src/components/ExportPdfDialog.jsx');
    const exports = [];
    const api = {
      exportPageInfo: async () => ({ numPages: 2, currentPage: 1, marked: [1], onlyModule: 'Final' }),
      exportPdfWithOptions: async ({ mode, deliver }) => {
        exports.push({ mode, deliver });
        return { canceled: true };
      },
    };
    const render = (kind) => act(async () => root.render(React.createElement(ExportPdfDialog, {
      key: kind,
      open: true,
      kind,
      api,
      onClose() {},
      graphClient: {},
      connectMicrosoft() {},
    })));

    async function click(element) {
      assert.ok(element);
      await act(async () => element.click());
    }

    const button = (label) => [...document.querySelectorAll('button')].find((el) => el.textContent === label);
    const exportButton = () => document.querySelector('.xpdf-go');
    // One Share menu row each: the dialog no longer asks where to.
    await render('pdf');
    assert.equal(document.querySelector('.pdft-h').textContent, 'Export PDF');
    const oneModule = () => document.querySelector('[data-export-one-module]');
    assert.match(oneModule().textContent, /^Only marks from Final go in/);
    await click(button('Flattened'));
    assert.equal(oneModule(), null, 'Flattened carries every module');
    await click(button('Annotated'));
    await click(exportButton());
    await render('pptx');
    assert.equal(document.querySelector('.pdft-h').textContent, 'Export PowerPoint');
    assert.equal(button('Annotated'), undefined);
    await click(exportButton());
    await render('onedrive');
    // A drive has the small shared window (KAL-1073): marks and pages fold away.
    const save = () => document.querySelector('[data-save-to-drive="onedrive"] [data-save]');
    assert.equal(save().textContent, 'Save');
    assert.equal(document.querySelector('[data-line="choices"] .save-drive__words').textContent, 'All pages, editable marks');
    await click(button('PowerPoint'));
    assert.equal(document.querySelector('[data-line="choices"] .save-drive__words').textContent, 'All pages, marks burned in');
    await click(save());
    await click(button('Plain'));
    await click(save());

    assert.deepEqual(exports, [
      { mode: 'annotated', deliver: true },
      { mode: 'flattened', deliver: false },
      { mode: 'flattened', deliver: false },
      { mode: 'plain', deliver: false },
    ]);
  } finally {
    await act(async () => root.unmount());
    await vite.close();
    window.close();
  }
});
