// KAL-975: gestures on a picked mark - the rotate grabber never flips for
// ever, and a pinch ends wherever its fingers came down.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { grabberSpotFree, guardRotateFlip, MAX_FLIPS_PER_PLACE, resolveRotateAbove } from '../src/utils/rotateGrabberRoom.js';
import { isPressOnOverhangingGrip } from '../src/utils/toolPressRouting.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('a bar under the quick bar still counts as covering the spot', () => {
  const viewer = { contains: (el) => el === page, getBoundingClientRect: () => ({ top: 0, bottom: 500, left: 0, right: 800 }) };
  const page = { closest: () => null };
  const sheetBar = { closest: () => null };
  const quickBar = { closest: (sel) => (sel.includes('data-selection-quick-bar') ? {} : null) };
  const docWith = (...stack) => ({ elementsFromPoint: () => stack });
  assert.equal(grabberSpotFree(docWith(quickBar, page), viewer, 100, 100, 10), true);
  assert.equal(grabberSpotFree(docWith(quickBar, sheetBar, page), viewer, 100, 100, 10), false);
});

test('the rotate grabber settles even when every flip changes the answer', () => {
  const guard = { key: null, flips: 0 };
  const centre = { x: 100, y: 100 };
  let isAbove = false;
  let flips = 0;
  for (let look = 0; look < 60; look += 1) {
    // Below reads taken while the grabber is there and free once it left.
    const spotFree = (_x, y) => (y > centre.y ? isAbove : true);
    const wanted = resolveRotateAbove({ isAbove, current: { x: 100, y: isAbove ? 40 : 160 }, centre, spotFree });
    assert.notEqual(wanted, isAbove, 'the two looks disagree for ever');
    const next = guardRotateFlip(guard, 'same place', isAbove, wanted);
    if (next !== isAbove) flips += 1;
    isAbove = next;
  }
  assert.equal(flips, MAX_FLIPS_PER_PLACE);
  // The mark moved, or the page scrolled: it may choose again.
  assert.equal(guardRotateFlip(guard, 'another place', isAbove, !isAbove), !isAbove);
});

test('a pinch also ends on the elements its fingers landed on', () => {
  const src = read('src/components/PdfjsViewerContainer.jsx');
  assert.match(src, /if \(!touches \|\| touches\.length < 2\) return;\s*watchPinchFingers\(touches\);/);
  assert.match(src, /function hearLostPinchEnd\(event\) \{\s*if \(heardEnds\.has\(event\) \|\| !isPinching\(\)\) return;/);
  assert.match(src, /releasePinchFingers\(\);\s*window\.removeEventListener\('blur', abortTouch\);/);
});

test('a grip hanging over the next page still takes the press; a bar over it does not', () => {
  const nextPage = {};
  const bar = {};
  const viewer = { contains: (el) => el === nextPage };
  const grip = { getBoundingClientRect: () => ({ left: 90, right: 134, top: 500, bottom: 544, width: 44, height: 44 }) };
  const svg = { closest: () => viewer, querySelectorAll: () => [grip] };
  assert.equal(isPressOnOverhangingGrip(svg, nextPage, 110, 520), true);
  assert.equal(isPressOnOverhangingGrip(svg, nextPage, 200, 520), false);
  assert.equal(isPressOnOverhangingGrip(svg, bar, 110, 520), false);
});
