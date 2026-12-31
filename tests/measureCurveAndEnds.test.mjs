import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sampleSpline, SPLINE_STEP } from '../src/utils/polySpline.js';
import { buildMeasureLabel, polylineLengthPt } from '../src/utils/measure/measureScale.js';
import { measureSegmentCaptions } from '../src/utils/measure/segmentCaptions.js';

const corners = [{ x: 0, y: 0 }, { x: 100, y: 80 }, { x: 200, y: 0 }];
const curved = (kind) => ({
  type: 'polyline', left: 0, top: 0, pathOffset: { x: 0, y: 0 },
  points: sampleSpline(corners, SPLINE_STEP),
  data: { spline: { step: SPLINE_STEP }, measure: { kind } },
});

test('a curved Polylength writes one caption for each clicked side', () => {
  const mark = curved('polylength');
  const captions = measureSegmentCaptions(mark, null);
  assert.equal(captions.length, 2);
  assert.deepEqual(captions.map((c) => c.index), [0, 1]);
  // Each reads its side along the curve, so it is longer than the straight side.
  const side = polylineLengthPt(mark.points.slice(0, SPLINE_STEP + 1));
  assert.ok(side > Math.hypot(100, 80));
  assert.ok(Math.abs(polylineLengthPt(mark.points) - 2 * side) < 1);
});

test('a side too short for its words shows them beside it, and only the total says there is no scale', () => {
  const mark = (length) => ({ type: 'polyline', left: 0, top: 0, points: [{ x: 0, y: 50 }, { x: length, y: 50 }], data: { measure: { kind: 'polylength' } } });
  const [long] = measureSegmentCaptions(mark(144), null);
  assert.deepEqual([long.text, long.place, long.y], ['2 in', 'inline', 50]);
  const [short] = measureSegmentCaptions(mark(20), null);
  assert.equal(short.place, 'above');
  assert.ok(short.y < 45, 'beside the line, not on it');
  assert.match(buildMeasureLabel(mark(20), null).text, /\(no scale\)/);
});

test('an angle drawn with Curve on reads the angle between its clicked arms', () => {
  const straight = { ...curved('angle'), points: corners, data: { measure: { kind: 'angle' } } };
  assert.equal(buildMeasureLabel(curved('angle'), null).text, buildMeasureLabel(straight, null).text);
});

test('Length offers no line endings, and Angle no Curve switch: neither would change the mark', () => {
  const shell = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  assert.match(shell, /!bottomToolbarApi\.measureMode && !isDimensionMeasure\(bottomToolbarApi\.selectedMeasure\?\.mark\)/);
  assert.match(shell, /bottomToolbarApi\.measureMode !== 'angle'/);
});
