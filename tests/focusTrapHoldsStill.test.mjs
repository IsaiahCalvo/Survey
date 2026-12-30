import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act, useRef } from 'react';

// KAL-1018: Set page scale has no text field, so its focus went to a tick box
// near the foot, and on a small phone the window opened scrolled past its
// first choices. The tick box still takes the focus; the window stays put.
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
Object.defineProperty(dom.window.HTMLElement.prototype, 'getClientRects', { configurable: true, value() { return [{ width: 10, height: 10 }]; } });

const { createRoot } = await import('react-dom/client');
const { useFocusTrap } = await import('../src/hooks/useFocusTrap.js');

async function openWith(type) {
  let asked = 'no focus';
  const focus = dom.window.HTMLElement.prototype.focus;
  dom.window.HTMLElement.prototype.focus = function (options) { asked = [this.id, options?.preventScroll === true]; return focus.call(this, options); };
  const Card = () => {
    const ref = useRef(null);
    useFocusTrap(ref, true, {});
    return React.createElement('div', { ref, role: 'dialog' },
      React.createElement('button', { type: 'button', id: 'first' }, '1/4'),
      React.createElement('input', { type, id: 'field' }));
  };
  const root = createRoot(document.getElementById('root'));
  await act(async () => { root.render(React.createElement(Card)); });
  dom.window.HTMLElement.prototype.focus = focus;
  await act(async () => { root.unmount(); });
  return asked;
}

test('a tick box takes the focus without scrolling the window to it', async () => {
  assert.deepEqual(await openWith('checkbox'), ['field', true]);
});

test('a text field is still scrolled into view', async () => {
  assert.deepEqual(await openWith('text'), ['field', false]);
});
