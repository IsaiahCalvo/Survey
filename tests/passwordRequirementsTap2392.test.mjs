// Survey #2392: on a touch screen a tap on the "Password requirements" (i)
// toggles the checklist and leaves it open; the mouseleave/pointerleave that
// touch sends right after does not close it. A tap outside or Escape does.
// A mouse still opens it on hover and closes it on leave.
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

async function loadComponent() {
  const file = path.join(repoRoot, 'src/components/PasswordRequirements.jsx');
  const reactUrl = pathToFileURL(require.resolve('react')).href;
  const jsxRuntimeUrl = pathToFileURL(require.resolve('react/jsx-runtime')).href;
  const source = (await readFile(file, 'utf8'))
    .replace("from 'react';", `from ${JSON.stringify(reactUrl)};`)
    .replace("from './authFlow';", `from ${JSON.stringify(pathToFileURL(path.join(repoRoot, 'src/components/authFlow.js')).href)};`)
    .replace("from './dismissRules';", `from ${JSON.stringify(pathToFileURL(path.join(repoRoot, 'src/components/dismissRules.js')).href)};`)
    .replace("import Icon from '../Icons';", 'const Icon = () => null;')
    .replace("import './PasswordRequirements.css';", '');
  const { code } = await transformWithOxc(source, file, { lang: 'jsx' });
  const dir = await mkdtemp(path.join(tmpdir(), 'pw-req-test-'));
  const out = path.join(dir, 'PasswordRequirements.mjs');
  await writeFile(out, code.replaceAll('"react/jsx-runtime"', JSON.stringify(jsxRuntimeUrl)));
  return { Component: (await import(pathToFileURL(out).href)).default, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

function pointer(window, type, pointerType) {
  const e = new window.MouseEvent(type, { bubbles: type !== 'pointerenter' && type !== 'pointerleave', cancelable: true });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  return e;
}

test('a tap toggles the checklist and touch leave events do not close it', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div><button id="outside">x</button>', { pretendToBeVisual: true, url: 'http://localhost/' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { Component, cleanup } = await loadComponent();
  const root = createRoot(document.getElementById('root'));
  const isOpen = () => document.body.textContent.includes('characters');
  try {
    await act(async () => root.render(React.createElement(Component, { password: '' })));
    const icon = document.querySelector('[aria-label="Password requirements"]');
    assert.equal(isOpen(), false);

    // Tap: pointerdown (touch), focus, click, then the leave events touch sends.
    await act(async () => {
      icon.dispatchEvent(pointer(dom.window, 'pointerdown', 'touch'));
      icon.focus();
      icon.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
      icon.dispatchEvent(pointer(dom.window, 'pointerout', 'touch'));
      icon.dispatchEvent(new dom.window.MouseEvent('mouseout', { bubbles: true }));
    });
    assert.equal(isOpen(), true, 'one tap leaves it open');

    // A second tap closes it.
    await act(async () => {
      icon.dispatchEvent(pointer(dom.window, 'pointerdown', 'touch'));
      icon.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    });
    assert.equal(isOpen(), false, 'a second tap closes it');

    // Open again, then a tap outside closes it.
    await act(async () => {
      icon.dispatchEvent(pointer(dom.window, 'pointerdown', 'touch'));
      icon.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    });
    assert.equal(isOpen(), true);
    await act(async () => { document.getElementById('outside').dispatchEvent(pointer(dom.window, 'pointerdown', 'touch')); });
    assert.equal(isOpen(), false, 'a tap outside closes it');

    // Open, then Escape closes it.
    await act(async () => {
      icon.dispatchEvent(pointer(dom.window, 'pointerdown', 'touch'));
      icon.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => { icon.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    assert.equal(isOpen(), false, 'Escape closes it');

    // A mouse opens it on hover and closes it on leave.
    await act(async () => { icon.dispatchEvent(pointer(dom.window, 'pointerover', 'mouse')); });
    assert.equal(isOpen(), true, 'mouse hover opens it');
    await act(async () => { icon.dispatchEvent(pointer(dom.window, 'pointerout', 'mouse')); });
    assert.equal(isOpen(), false, 'mouse leave closes it');
  } finally {
    await act(async () => root.unmount());
    await cleanup();
  }
});

test('inside a focus-trapped dialog, Escape closes only the checklist', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { Component, cleanup } = await loadComponent();
  // In the app the rules install on window when the module loads, before any
  // dialog mounts. This test builds a fresh window, so install them on it.
  const { installDismissRules } = await import(pathToFileURL(path.join(repoRoot, 'src/components/dismissRules.js')).href);
  installDismissRules(dom.window);
  // Account settings' useFocusTrap: a window/capture keydown listener that
  // takes Escape and shuts the whole dialog. It mounts after the module loads.
  let dialogClosed = false;
  dom.window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    e.stopImmediatePropagation();
    dialogClosed = true;
  }, true);
  const root = createRoot(document.getElementById('root'));
  const isOpen = () => document.body.textContent.includes('characters');
  try {
    await act(async () => root.render(React.createElement(Component, { password: '' })));
    const icon = document.querySelector('[aria-label="Password requirements"]');
    await act(async () => { icon.focus(); });
    assert.equal(isOpen(), true, 'keyboard focus opens it');
    await act(async () => { icon.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    assert.equal(isOpen(), false, 'Escape closes the checklist');
    assert.equal(dialogClosed, false, 'the dialog stays open');
    assert.equal(document.activeElement, icon, 'focus stays on the (i)');
    // With the checklist shut, the next Escape belongs to the dialog.
    await act(async () => { icon.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    assert.equal(dialogClosed, true, 'a second Escape reaches the dialog');
  } finally {
    await act(async () => root.unmount());
    await cleanup();
  }
});
