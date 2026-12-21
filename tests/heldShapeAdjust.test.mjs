import assert from 'node:assert/strict';
import test from 'node:test';
import { adjustHeldShape, turnHeldShapeOutline } from '../src/utils/heldShapeAdjust.js';
import { fittedPreviewPoints } from '../src/utils/holdToShape.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test('a held line pivots on its start and its end follows the finger', () => {
  const fit = { kind: 'line', start: { x: 0, y: 0 }, end: { x: 100, y: 0 } };
  const next = adjustHeldShape(fit, { x: 100, y: 0 }, { x: 60, y: 80 });
  assert.deepEqual(next.start, { x: 0, y: 0 });
  near(next.end.x, 60); near(next.end.y, 80);
  assert.deepEqual(fit.end, { x: 100, y: 0 }, 'the snapped shape is not changed');
});

test('a held line lands on level or upright when the finger is within 4 degrees', () => {
  const fit = { kind: 'line', start: { x: 0, y: 0 }, end: { x: 100, y: 10 } };
  const next = adjustHeldShape(fit, fit.end, { x: 150, y: 6 });
  near(next.end.y, 0, 1e-9);
  near(next.end.x, Math.hypot(150, 6), 1e-6);
});

test('a held rect grows about its centre and keeps its turn as an angle', () => {
  const fit = { kind: 'rect', start: { x: 0, y: 0 }, end: { x: 100, y: 50 } };
  const grown = adjustHeldShape(fit, { x: 100, y: 50 }, { x: 150, y: 75 });
  assert.deepEqual(grown.start, { x: -50, y: -25 });
  assert.deepEqual(grown.end, { x: 150, y: 75 });
  assert.equal(grown.angle, undefined);
  // Grab the right edge middle and swing it a quarter turn down.
  const turned = adjustHeldShape(fit, { x: 100, y: 25 }, { x: 50, y: 75 });
  assert.equal(turned.angle, 90);
  near(turned.start.x, 0); near(turned.end.x, 100);
  const outline = fittedPreviewPoints(turned);
  near(outline[0].x, 75); near(outline[0].y, -25);
});

test('a small wobble on a box stays square to the page', () => {
  const fit = { kind: 'ellipse', start: { x: 0, y: 0 }, end: { x: 100, y: 100 } };
  const next = adjustHeldShape(fit, { x: 100, y: 50 }, { x: 120, y: 54 });
  assert.equal(next.angle, undefined);
  assert.ok(next.end.x > 100);
});

test('a held triangle turns and grows about its middle', () => {
  const fit = { kind: 'triangle', vertices: [{ x: 0, y: 0 }, { x: 90, y: 0 }, { x: 0, y: 90 }] };
  const next = adjustHeldShape(fit, { x: 0, y: 90 }, { x: 30, y: 150 });
  near(next.vertices[2].x, 30); near(next.vertices[2].y, 150);
});

test('an arrow carries its wings with the end', () => {
  const fit = { kind: 'arrow', start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, wings: [{ x: 90, y: -8 }, { x: 90, y: 8 }] };
  const next = adjustHeldShape(fit, fit.end, { x: 0, y: 200 });
  near(next.end.x, 0); near(next.end.y, 200);
  near(next.wings[0].x, 16); near(next.wings[0].y, 180);
});

test('no move it can read leaves the shape as it was', () => {
  const fit = { kind: 'rect', start: { x: 0, y: 0 }, end: { x: 100, y: 100 } };
  assert.equal(adjustHeldShape(fit, { x: 50, y: 50 }, { x: 80, y: 80 }), fit);
  assert.equal(adjustHeldShape(null, { x: 0, y: 0 }, { x: 1, y: 1 }), null);
  assert.equal(turnHeldShapeOutline([{ x: 1, y: 1 }], { kind: 'line' })[0].x, 1);
});
