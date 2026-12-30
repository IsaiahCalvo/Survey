// KAL-1065: a mark picked on a phone glides out from under the bars.
import test from 'node:test';
import assert from 'node:assert/strict';
import { boxRound, scrollToClear } from '../src/utils/pickClearOfBars.js';
import { classifySelectionGrabTarget } from '../src/utils/toolPressRouting.js';

const area = { left: 40, top: 90, right: 440, bottom: 810 };
const box = (left, top, w, h) => ({ left, top, right: left + w, bottom: top + h });

test('a mark clear of the bars stays where it is', () => {
  assert.deepEqual(scrollToClear(box(100, 300, 80, 80), area), { left: 0, top: 0 });
});
test('a mark under the foot bars or the settings row moves by just what it takes', () => {
  assert.equal(scrollToClear(box(100, 760, 80, 80), area).top, 36);
  assert.equal(scrollToClear(box(100, 70, 80, 80), area).top, -26);
  assert.equal(scrollToClear(box(400, 300, 80, 80), area).left, 46);
});
test('a mark too big to clear both ends stays put', () => {
  assert.deepEqual(scrollToClear(box(0, 0, 500, 900), area), { left: 0, top: 0 });
});
test('the box takes in the handles that stand off the mark', () => {
  assert.deepEqual(boxRound([box(100, 300, 80, 80), null, box(130, 250, 24, 24)]), { left: 100, top: 250, right: 180, bottom: 380 });
  assert.equal(boxRound([]), null);
});
test("a press on a line's end or bend dot is a press on a handle, so Pan leaves it alone", () => {
  const svg = { contains: () => true };
  const el = (name) => ({ closest: (selector) => (selector.includes(`[${name}]`) ? {} : null) });
  for (const name of ['data-line-grabber', 'data-handle']) assert.equal(classifySelectionGrabTarget(el(name), svg, {}).key, 'handle');
});
