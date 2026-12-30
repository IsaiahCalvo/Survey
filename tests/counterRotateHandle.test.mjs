import { annotationTools } from '../src/suite/annotationTools.js';
// Owner 2026-10-26: double-clicking a counter pin shows a turn handle that
// must turn it. Every counter is drawn with lockRotation (its round body never
// spins); the handle turns the pointer, so lockRotation must not block it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAnnotationTransformHandleLocked } from '../src/utils/annotationSelectionEligibility.js';
import { readFileSync } from 'node:fs';

const counter = {
  type: 'circle',
  left: 505.75,
  top: 621.02,
  radius: 14,
  lockScalingX: true,
  lockScalingY: true,
  lockRotation: true,
  data: { type: 'counter', pointerAngle: 320, displayNumber: 2 },
};

test('a counter pin drawn with lockRotation can still be turned by its handle', () => {
  assert.equal(isAnnotationTransformHandleLocked(counter, 'mtr'), false);
});

test('lockRotation still locks the turn handle on every other mark', () => {
  const rect = { type: 'Rect', lockRotation: true, data: {} };
  assert.equal(isAnnotationTransformHandleLocked(rect, 'mtr'), true);
});

test('Polygon and Polyline have their own line width, like every other shape tool', () => {
  for (const tool of ['polygon', 'polyline']) {
    assert.equal(annotationTools[tool].strokeWidth, 2);
    assert.equal(annotationTools[tool].strokeColor, '#ff0000');
  }
});

// KAL-1065: the visible circle of the turn handle carries no grip name, so
// when it took the press itself, Pan moved the page instead of the pointer.
test('only the named pad of the counter turn handle takes a press', () => {
  const source = readFileSync(new URL('../src/components/SVGAnnotationLayer.jsx', import.meta.url), 'utf8');
  const start = source.indexOf('data-counter-rotate-grabber="true"');
  const grabber = source.slice(start, source.indexOf('{besideGrip && (', start));
  assert.ok(start > 0 && grabber.length < 4000);
  assert.equal(grabber.split('{...counterRotateHandlers}').length - 1, 1);
  const visible = grabber.slice(grabber.lastIndexOf('<circle'));
  assert.match(visible, /pointerEvents: 'none'/);
});
