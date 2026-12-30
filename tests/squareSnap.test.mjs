import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SQUARE_SNAP_COARSE_PX, SQUARE_SNAP_PX, createSquareSnapGate, isNearSquare, snapDrawToSquare, snapToSquare, squareGuide, squareSnapReach,
} from '../src/utils/squareSnap.js';
import { sameSnapGuides, withSquareGuide } from '../src/utils/snapGuides.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test('sides that come close settle on the longer side, and let go past the reach', () => {
  assert.deepEqual(snapToSquare({ width: 200, height: 192 }), { width: 200, height: 200, square: true });
  assert.deepEqual(snapToSquare({ width: 190, height: 200 }), { width: 200, height: 200, square: true });
  assert.deepEqual(snapToSquare({ width: 200, height: 189 }), { width: 200, height: 189, square: false });
});

test('the reach is screen px at every zoom, wider for a finger, and small on a small shape', () => {
  assert.equal(squareSnapReach(400, 400), SQUARE_SNAP_PX);
  assert.equal(squareSnapReach(400, 400, { unitsPerPx: 0.25 }), SQUARE_SNAP_PX / 4);
  assert.equal(squareSnapReach(400, 400, { coarse: true }), SQUARE_SNAP_COARSE_PX);
  near(squareSnapReach(30, 20), 3);
  assert.equal(isNearSquare(30, 26), false);
  assert.equal(isNearSquare(0, 0), false);
});

test('a side grabber settles its own side on the other one', () => {
  assert.deepEqual(snapToSquare({ width: 207, height: 200, affectsY: false }), { width: 200, height: 200, square: true });
  assert.deepEqual(snapToSquare({ width: 200, height: 193, affectsX: false }), { width: 200, height: 200, square: true });
});

test('a side lined up with another mark stays there', () => {
  assert.deepEqual(snapToSquare({ width: 195, height: 200, heldX: true }), { width: 195, height: 195, square: true });
  assert.deepEqual(snapToSquare({ width: 195, height: 200, heldX: true, heldY: true }), { width: 195, height: 200, square: false });
  assert.equal(snapToSquare({ width: 195, height: 200, heldX: true, affectsY: false }).square, false);
});

test('the square stays on the page', () => {
  assert.deepEqual(snapToSquare({ width: 200, height: 194, maxHeight: 196 }), { width: 196, height: 196, square: true });
  assert.equal(snapToSquare({ width: 200, height: 194, heldX: true, maxHeight: 196 }).square, false);
  const r = snapDrawToSquare({ x: 100, y: 604 }, { x: 300, y: 798 }, { pageWidth: 600, pageHeight: 800 });
  assert.deepEqual(r, { point: { x: 296, y: 800 }, square: true });
});

test('a drawn box settles in every direction', () => {
  assert.deepEqual(snapDrawToSquare({ x: 300, y: 300 }, { x: 100, y: 105 }).point, { x: 100, y: 100 });
  assert.deepEqual(snapDrawToSquare({ x: 300, y: 300 }, { x: 495, y: 100 }).point, { x: 500, y: 100 });
  assert.deepEqual(snapDrawToSquare({ x: 0, y: 0 }, { x: 200, y: 120 }), { point: { x: 200, y: 120 }, square: false });
  // With no page there is room past the origin too (Plot's Viewport has no edge).
  assert.deepEqual(snapDrawToSquare({ x: 100, y: 100 }, { x: 300, y: -94 }).point, { x: 300, y: -100 });
  // A pointer past the page's edge never pulls the shape in to a small square.
  assert.equal(snapDrawToSquare({ x: 100, y: 100 }, { x: -100, y: 294 }, { pageWidth: 600, pageHeight: 800 }).square, false);
});

test('a shape left a little off square stays so until it has been clear of square', () => {
  const gate = createSquareSnapGate({ width: 200, height: 194 });
  assert.equal(snapToSquare({ width: 201, height: 195, gate }).square, false);
  assert.equal(snapToSquare({ width: 240, height: 195, gate }).square, false);
  assert.equal(snapToSquare({ width: 201, height: 195, gate }).square, true);
});

test('a square grows as a square from its corner, and a side grabber pulls it free at once', () => {
  const corner = createSquareSnapGate({ width: 200, height: 200, corner: true });
  assert.equal(snapToSquare({ width: 230, height: 224, gate: corner }).square, true);
  const side = createSquareSnapGate({ width: 200, height: 200, corner: false });
  assert.deepEqual(snapToSquare({ width: 203, height: 200, affectsY: false, gate: side }), { width: 203, height: 200, square: false });
});

test('the guide runs through the corner under the pointer and turns with the shape', () => {
  const box = { left: 10, top: 20, width: 100, height: 100 };
  assert.deepEqual(squareGuide(box, 'br'), { x1: 10, y1: 20, x2: 110, y2: 120 });
  assert.deepEqual(squareGuide(box, 'tr'), { x1: 10, y1: 120, x2: 110, y2: 20 });
  const turned = squareGuide({ ...box, angle: 90 }, 'br');
  near(turned.x1, 110); near(turned.y1, 20); near(turned.x2, 10); near(turned.y2, 120);
});

test('the guide joins the other snap guides', () => {
  const line = squareGuide({ left: 0, top: 0, width: 10, height: 10 });
  assert.equal(withSquareGuide(null, null), null);
  const both = withSquareGuide({ lines: [{ axis: 'x', value: 1, min: 0, max: 1 }], points: [] }, line);
  assert.equal(both.lines.length, 1);
  assert.equal(sameSnapGuides(both, { ...both, square: { ...line } }), true);
  assert.equal(sameSnapGuides(both, { ...both, square: { ...line, x2: 11 } }), false);
  assert.equal(sameSnapGuides(both, { lines: both.lines, points: [] }), false);
});

test('pulled through on one axis, the line still runs through the corner in hand', () => {
  const box = { left: 0, top: 0, width: 100, height: 100 };
  assert.deepEqual(squareGuide(box, 'br', true), squareGuide(box, 'tr'));
  assert.deepEqual(squareGuide(box, 'tr', true), squareGuide(box, 'br'));
});
