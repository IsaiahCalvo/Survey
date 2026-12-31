// #2402: Safari's own Tab skips buttons, so a focus trap that only stepped in
// at the dialog's two ends let Tab walk from a text field straight out of the
// Welcome and Export PDF dialogs. The traps now move focus on every Tab.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act, useRef } from 'react';

function setupDom(html = '<div id="root"></div>') {
  const dom = new JSDOM(`<!doctype html><button id="behind">Behind</button>${html}`, { pretendToBeVisual: true, url: 'http://localhost/' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return 10; } });
  return dom;
}

const { tabbableOrder, nextTabStop, leaveStepToBrowser } = await import('../src/hooks/trapTabStep.js');

test('tab order: positive tabindex first, then page order; a radio group is one stop', () => {
  setupDom(`<div id="box">
    <input id="name">
    <button id="b1">One</button>
    <input type="radio" name="mode" id="r1"><input type="radio" name="mode" id="r2" checked>
    <button id="b2" tabindex="2">Two</button>
    <button id="b3" tabindex="1">Three</button>
  </div>`);
  const all = [...document.querySelectorAll('#box input, #box button')];
  assert.deepEqual(tabbableOrder(all).map((el) => el.id), ['b3', 'b2', 'name', 'b1', 'r2']);
});

test('a roving group (tabindex -1 on all but the chosen) is one stop', () => {
  // Export PDF's "Export as" (ButtonGroup): only the chosen choice is 0.
  setupDom(`<div id="box">
    <div role="radiogroup">
      <button id="annotated" role="radio" aria-checked="true" tabindex="0">Annotated</button>
      <button id="flattened" role="radio" aria-checked="false" tabindex="-1">Flattened</button>
      <button id="plain" role="radio" aria-checked="false" tabindex="-1">Plain</button>
    </div>
    <button id="cancel">Cancel</button>
  </div>`);
  const box = document.getElementById('box');
  const order = tabbableOrder([...box.querySelectorAll('button')]);
  assert.deepEqual(order.map((el) => el.id), ['annotated', 'cancel']);
  // Arrow keys moved focus onto a -1 choice: Tab goes on to the next stop.
  assert.equal(nextTabStop(order, document.getElementById('flattened'), false, box)?.id, 'cancel');
  assert.equal(nextTabStop(order, document.getElementById('flattened'), true, box)?.id, 'annotated');
});

test('next stop wraps at both ends, and focus outside comes back in', () => {
  setupDom('<div id="box"><input id="a"><button id="b">B</button><button id="c">C</button></div>');
  const box = document.getElementById('box');
  const order = tabbableOrder([...box.querySelectorAll('input, button')]);
  const id = (el) => el?.id;
  assert.equal(id(nextTabStop(order, document.getElementById('a'), false, box)), 'b');
  assert.equal(id(nextTabStop(order, document.getElementById('c'), false, box)), 'a');
  assert.equal(id(nextTabStop(order, document.getElementById('a'), true, box)), 'c');
  const behind = document.getElementById('behind');
  assert.equal(id(nextTabStop(order, behind, false, box)), 'a');
  assert.equal(id(nextTabStop(order, behind, true, box)), 'c');
  // Focus on the container itself goes to the first stop inside it.
  box.tabIndex = -1;
  assert.equal(id(nextTabStop(order, box, false, box)), 'a');
});

test('the step past Cloudflare\'s check is the browser\'s, both ways, and never leaves the dialog', async () => {
  setupDom('<div id="box"><input id="a"><input id="b"><div data-tab-inside></div><button id="c">C</button><button id="d">D</button></div>');
  window.Element.prototype.getClientRects = () => [1];
  const box = document.getElementById('box');
  const order = tabbableOrder([...box.querySelectorAll('input, button')]);
  const left = (id, backwards) => {
    const active = document.getElementById(id);
    return leaveStepToBrowser(box, active, nextTabStop(order, active, backwards, box), backwards);
  };
  assert.deepEqual(['a', 'b', 'c', 'd'].map((id) => left(id, false)), [false, true, false, false]);
  assert.deepEqual(['a', 'b', 'c', 'd'].map((id) => left(id, true)), [false, false, true, false]);
  // Safari's own Tab skips buttons and can walk out: focus comes back.
  document.getElementById('b').focus();
  left('b', false);
  document.getElementById('behind').focus();
  await new Promise((done) => { setTimeout(done, 5); });
  assert.equal(document.activeElement.id, 'c');
  // At the end of the dialog, with nothing after it.
  box.append(document.querySelector('[data-tab-inside]'));
  assert.deepEqual([left('d', false), left('a', true), left('c', false)], [true, false, false]);
});

test('useFocusTrap moves focus itself on a Tab from the middle of the dialog', async () => {
  setupDom();
  const { createRoot } = await import('react-dom/client');
  const { useFocusTrap } = await import('../src/hooks/useFocusTrap.js');
  function Dialog() {
    const ref = useRef(null);
    useFocusTrap(ref, true, { onEscape: () => {} });
    return React.createElement('div', { ref, role: 'dialog' },
      React.createElement('input', { id: 'email' }),
      React.createElement('button', { id: 'show' }, 'Show'),
      React.createElement('button', { id: 'go' }, 'Continue'));
  }
  const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(Dialog)));
  assert.equal(document.activeElement.id, 'email', 'the field takes focus');
  const tab = (shiftKey = false) => {
    const e = new window.KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(e);
    return e;
  };
  // Safari would skip the buttons and leave; the trap must step for it.
  assert.ok(tab().defaultPrevented, 'a middle Tab is handled by the trap');
  assert.equal(document.activeElement.id, 'show');
  tab();
  assert.equal(document.activeElement.id, 'go');
  tab();
  assert.equal(document.activeElement.id, 'email', 'wraps to the start');
  assert.ok(tab(true).defaultPrevented);
  assert.equal(document.activeElement.id, 'go', 'Shift+Tab wraps to the end');
  await act(async () => root.unmount());
});
