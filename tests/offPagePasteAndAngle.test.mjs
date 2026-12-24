// KAL-1000: Ctrl+V with the pointer off the pages still pastes, and an Angle
// waits for its third point. Both as Walkthru does them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clientPastePointInPageFrame } from '../src/utils/pagePresentation.js';

const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
const layer = readFileSync(new URL('../src/components/SVGAnnotationLayer.jsx', import.meta.url), 'utf8');

test('no point on a page means the paste steps off the original', () => {
  const frame = { left: 0, top: 0, width: 100, height: 100 };
  assert.equal(clientPastePointInPageFrame({ clientX: NaN, clientY: NaN }, frame, { width: 612, height: 792 }), null);
  assert.match(viewer, /pageNumber = coercePageNumber\(pageNumRef\.current, Number\.POSITIVE_INFINITY\);\s*x = NaN;[^\n]*\s*y = NaN;/);
});

test('a repeat paste off the page steps on again', () => {
  const body = viewer.match(/const resolvePasteRepeatCount = useCallback\(\(clientX, clientY\) => \{([\s\S]*?)\n {2}\}, \[\]\);/)[1];
  const count = new Function('lastPasteAnchorRef', 'clientX', 'clientY', body);
  const ref = { current: { x: null, y: null, count: 0 } };
  assert.deepEqual([count(ref, NaN, NaN), count(ref, NaN, NaN), count(ref, 10, 10), count(ref, 11, 11), count(ref, 40, 11)], [0, 1, 0, 1, 0]);
});

test('an Angle does not save with two points', () => {
  assert.match(layer, /if \(measureMode === 'angle' && resolved\.points\.length < ANGLE_MEASURE_POINTS\) return false;\s*polyDraftRef\.current = null;/);
  assert.match(layer, /const canFinish = canFinishPolyDraft\(polyDraft\) && measureMode !== 'angle';/);
});
