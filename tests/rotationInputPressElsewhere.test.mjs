import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { transformWithOxc } from 'vite';

// The real angle box, mounted.
async function component() {
  const file = new URL('../src/components/RotationInputField.jsx', import.meta.url);
  const { code } = await transformWithOxc(readFileSync(file, 'utf8'), 'RotationInputField.jsx', { lang: 'jsx' });
  const built = code
    .replace(/from\s*(["'])(\.[^"']+)\1/g, (_, q, path) => {
      const url = new URL(path, file).href;
      return `from ${JSON.stringify(/\.m?js$/.test(url) ? url : `${url}.js`)}`;
    })
    .replace(/from\s*(["'])(react[^"']*)\1/g, (_, q, name) => `from ${JSON.stringify(import.meta.resolve(name))}`);
  return import(`data:text/javascript;base64,${Buffer.from(built).toString('base64')}`);
}

test('a press on another mark hands the typed angle to the mark it was typed for, then shuts the box', async (t) => {
  const { default: RotationInputField } = await component();
  const dom = new JSDOM('<main></main><div id="host"><svg></svg></div><button id="other"></button>', { url: 'http://localhost/' });
  const { window } = dom;
  // React read this page as an old browser: it was loaded before the window was.
  window.HTMLElement.prototype.attachEvent = () => {};
  window.HTMLElement.prototype.detachEvent = () => {};
  const before = Object.getOwnPropertyDescriptors(globalThis);
  const globals = { window, document: window.document, Node: window.Node, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true });
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(async () => root.unmount());
    window.close();
    for (const name of Object.keys(globals)) {
      if (before[name]) Object.defineProperty(globalThis, name, before[name]);
      else delete globalThis[name];
    }
  });

  const commits = [];
  let dismissed = 0;
  const show = (annotationIndex) => act(async () => root.render(React.createElement(RotationInputField, {
    svgRef: { current: document.querySelector('svg') },
    hostEl: document.getElementById('host'),
    angle: 0,
    annotationIndex,
    isRotating: false,
    isVisible: true,
    onCommit: (index, angle) => commits.push([index, angle]),
    onDismiss: () => { dismissed += 1; },
  })));
  await show(1);
  const input = document.querySelector('[data-rotation-input-field] input');
  await act(async () => input.focus());
  input.value = '30';

  const press = (target) => act(async () => target.dispatchEvent(new window.Event('pointerdown', { bubbles: true })));
  await press(input);
  assert.deepEqual(commits, [], 'a press in the box itself (the caret) ends nothing');
  assert.equal(document.activeElement, input);

  await press(document.getElementById('other'));
  await show(2);
  assert.deepEqual(commits, [[1, 30]]);
  assert.equal(dismissed, 1);
  assert.notEqual(document.activeElement, input);
});
