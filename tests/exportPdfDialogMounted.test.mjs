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
      exportPdfWithOptions: async ({ mode, deliver }) => {
        exports.push({ mode, deliver });
        return { canceled: true };
      },
    };
    await act(async () => root.render(React.createElement(ExportPdfDialog, {
      open: true,
      api,
      onClose() {},
      graphClient: {},
      connectMicrosoft() {},
    })));

    async function click(element) {
      assert.ok(element);
      await act(async () => element.click());
    }

    async function pickDestination(label) {
      await click(document.querySelector('.value-select button'));
      await click([...document.querySelectorAll('[role="option"]')]
        .find((option) => option.textContent === label));
    }

    const exportButton = () => document.querySelector('.xpdf-go');
    await click(exportButton());
    await pickDestination('Download PowerPoint (.pptx)');
    await click(exportButton());
    await pickDestination('Save PowerPoint to OneDrive / SharePoint');
    await click(exportButton());
    await click([...document.querySelectorAll('button')].find((button) => button.textContent === 'Plain'));
    await click(exportButton());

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
