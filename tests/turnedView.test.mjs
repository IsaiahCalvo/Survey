import test from 'node:test';
import assert from 'node:assert/strict';
import { isTurn, scrollToSpot, spotInMiddle, watchPhoneEdges } from '../src/utils/turnedView.js';

const tall = { viewWidth: 357, viewHeight: 678, inset: 0 };
const wide = { viewWidth: 816, viewHeight: 278, inset: 0 };
const page = { left: 14, top: 58, width: 1200, height: 1600 };

test('a phone turned and turned back shows the spot it showed', () => {
  const from = { scrollLeft: 300, scrollTop: 500 };
  const spot = spotInMiddle({ ...from, ...tall, page });
  const side = scrollToSpot(spot, { ...wide, page });
  const again = spotInMiddle({ scrollLeft: side.left, scrollTop: side.top, ...wide, page });
  assert.ok(Math.abs(again.x - spot.x) < 1e-9 && Math.abs(again.y - spot.y) < 1e-9);
  const back = scrollToSpot(spot, { ...tall, page });
  assert.ok(Math.abs(back.left - 300) < 1e-6 && Math.abs(back.top - 500) < 1e-6);
});

test('the spot never asks for more scroll than there is', () => {
  const spot = spotInMiddle({ scrollLeft: 0, scrollTop: 0, ...tall, page });
  assert.deepEqual(scrollToSpot(spot, { ...wide, page }), { left: 0, top: 200 });
  assert.deepEqual(scrollToSpot({ x: 1, y: 1 }, { ...wide, page, maxLeft: 90, maxTop: 70 }), { left: 90, top: 70 });
});

test('the middle is that of the part you see, under a bar over the page', () => {
  const spot = spotInMiddle({ scrollLeft: 0, scrollTop: 0, viewWidth: 100, viewHeight: 300, inset: 100, page: { left: 0, top: 0, width: 100, height: 400 } });
  assert.equal(spot.y, 0.5);
});

test('a turn is a big change of width, not a bar or a rail', () => {
  assert.equal(isTurn(357, 816), true);
  assert.equal(isTurn(357, 360), false);
  assert.equal(isTurn(0, 816), false);
});

test('new phone edges with no window resize are told as one, and the watch ends with its last user', () => {
  const box = { offsetWidth: 0, offsetHeight: 59, style: {}, setAttribute() {}, remove() { box.gone = true; } };
  const heard = [];
  let fire = null;
  let watches = 0;
  const win = {
    document: { body: { append() {} }, createElement: () => box },
    ResizeObserver: class { constructor(cb) { fire = cb; watches += 1; } observe() {} disconnect() {} },
    Event: class { constructor(type) { this.type = type; } },
    dispatchEvent: (event) => heard.push(event.type),
  };
  const first = watchPhoneEdges(win);
  const second = watchPhoneEdges(win);
  assert.equal(watches, 1);
  fire();
  assert.deepEqual(heard, [], 'the first measure is no change');
  Object.assign(box, { offsetWidth: 59, offsetHeight: 0 });
  fire();
  fire();
  assert.deepEqual(heard, ['resize']);
  first();
  first();
  assert.equal(box.gone, undefined);
  second();
  assert.equal(box.gone, true);
});
