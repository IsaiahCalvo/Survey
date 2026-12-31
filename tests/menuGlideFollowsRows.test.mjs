// The hover strip of a menu goes with the row it sits on. In the account menu
// Sign out gives its place to "Sign out of Survey?", and the strip used to stay
// behind as a red band over the question.
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createServer } from 'vite';

test('the hover strip leaves with its row, and stays with a row that is still there', async () => {
  const dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  Object.assign(globalThis, {
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    Element: window.Element,
    MutationObserver: window.MutationObserver,
    getComputedStyle: window.getComputedStyle,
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
    const { default: MenuGlide } = await vite.ssrLoadModule('/src/components/MenuGlide.jsx');
    const h = React.createElement;
    const row = (id, danger) => h('button', { key: id, id, role: 'menuitem', className: danger ? 'is-danger' : '' }, id);
    const render = (...rows) => act(async () => root.render(h('div', { role: 'menu' }, h(MenuGlide), rows)));
    const point = (id) => act(async () => {
      document.getElementById(id).dispatchEvent(new window.Event('pointerover', { bubbles: true }));
    });
    const strip = () => document.querySelector('.menu-glide');

    await render(row('settings'), row('signout', true));
    await point('signout');
    assert.equal(strip().hasAttribute('data-on'), true);
    assert.equal(strip().hasAttribute('data-danger'), true);

    await render(row('settings'), h('div', { key: 'question', id: 'question' }, 'Sign out of Survey?'));
    assert.equal(strip().hasAttribute('data-on'), false);

    await point('settings');
    assert.equal(strip().hasAttribute('data-on'), true);
    await render(row('news'), row('settings'));
    assert.equal(strip().hasAttribute('data-on'), true);
  } finally {
    await act(async () => root.unmount());
    await vite.close();
    window.close();
  }
});
