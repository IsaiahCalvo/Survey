import test from 'node:test';
import assert from 'node:assert/strict';
import { createWheelTail } from '../src/utils/wheelTail.js';

// KAL-1022: a Mac's trackpad goes on scrolling after the fingers lift. A fit pressed then must not be dragged away.
/** Feeds one event every `gap` ms and says which ones were dropped. */
function feed(tail, sizes, from, gap = 16) {
  return sizes.map((dy, i) => tail.drops({ dx: 0, dy, at: from + i * gap }));
}
const runningOut = Array.from({ length: 60 }, (_, i) => Math.max(1, Math.round(60 * 0.94 ** i)));

test('drops none of a swipe when nothing was pressed', () => {
  assert.equal(feed(createWheelTail(), runningOut, 1000).some(Boolean), false);
});

test('drops all that is left of it after a press', () => {
  const tail = createWheelTail();
  feed(tail, runningOut.slice(0, 10), 1000);
  tail.press(1160);
  assert.equal(feed(tail, runningOut.slice(10), 1165).every(Boolean), true);
});

test('lets the first swipe after a rest through at once', () => {
  const tail = createWheelTail();
  feed(tail, runningOut.slice(0, 10), 1000);
  tail.press(1160);
  feed(tail, runningOut.slice(10), 1165);
  assert.deepEqual(feed(tail, [3, 8, 20], 2300), [false, false, false]);
});

test('a press long after the last swipe drops nothing', () => {
  const tail = createWheelTail();
  feed(tail, runningOut, 1000);
  tail.press(4000);
  assert.equal(tail.dropping, false);
  assert.deepEqual(feed(tail, [3, 8, 20], 4010), [false, false, false]);
});

test('a turn the other way, or fingers that push again, take the page back', () => {
  for (const next of [[-5, -9], [14, 22, 34, 50]]) {
    const tail = createWheelTail();
    feed(tail, runningOut.slice(0, 30), 1000);
    tail.press(1480);
    assert.deepEqual(feed(tail, [9, 8], 1485), [true, true]);
    assert.equal(feed(tail, next, 1520).at(-1), false);
  }
});

test('a mouse wheel rolled on and on is not held for long', () => {
  const tail = createWheelTail();
  feed(tail, [100, 100, 100], 1000, 60);
  tail.press(1130);
  assert.deepEqual(feed(tail, Array(8).fill(100), 1180, 60).slice(4), [false, false, false, false]);
});

test('never lasts past three seconds', () => {
  const tail = createWheelTail();
  feed(tail, [5, 4], 1000);
  tail.press(1020);
  assert.equal(feed(tail, Array.from({ length: 240 }, (_, i) => 3 - (i % 2)), 1030).at(-1), false);
});
