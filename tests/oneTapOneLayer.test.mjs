// KAL-1076: a tap beside a menu that stands over a phone drawer shuts the menu
// alone. It used to shut the drawer in the same tap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { shutOneLayerPerTap } from '../src/mobile/oneTapOneLayer.js';

const setUp = (menu) => {
  const { window } = new JSDOM(`<button class="mobile-pdf-sheet-backdrop"></button>
    <div role="dialog"><p id="in"></p>${menu === 'inside' ? '<div role="menu"></div>' : ''}</div>
    ${menu === 'over' ? '<div role="menu" id="menu"></div>' : ''}`);
  const doc = window.document;
  // jsdom draws nothing: what is on top is the menu over the drawer, if any.
  doc.elementFromPoint = () => doc.getElementById('menu') ?? doc.querySelector('[role="dialog"]');
  const stop = shutOneLayerPerTap(doc);
  let closed = 0;
  const backdrop = doc.querySelector('button');
  backdrop.addEventListener('click', () => { closed += 1; });
  // The menu goes on the press, as the app's own menus do.
  doc.addEventListener('pointerdown', () => doc.getElementById('menu')?.remove());
  const tap = (el) => {
    el.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
    el.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
  };
  return { tap, backdrop, stop, doc, closed: () => closed };
};

test('the first tap shuts the menu, the next one the drawer', () => {
  const s = setUp('over');
  s.tap(s.backdrop);
  assert.equal(s.closed(), 0);
  s.tap(s.backdrop);
  assert.equal(s.closed(), 1);
  s.stop();
});

test('with no menu over it, one tap shuts the drawer', () => {
  const s = setUp('none');
  s.tap(s.backdrop);
  assert.equal(s.closed(), 1);
  s.stop();
});

test('a menu left in the page under the drawer does not hold it open', () => {
  const s = setUp('over');
  s.doc.elementFromPoint = () => s.backdrop;
  s.tap(s.backdrop);
  assert.equal(s.closed(), 1);
  s.stop();
});

test('a menu that is the drawer itself (Share) shuts with one tap', () => {
  const s = setUp('inside');
  s.tap(s.backdrop);
  assert.equal(s.closed(), 1);
  s.stop();
});
