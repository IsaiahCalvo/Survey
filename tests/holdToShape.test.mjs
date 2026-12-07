import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fitStroke, fittedPreviewPoints, isHoldToShapeEnabled, setHoldToShapeEnabled,
  SMART_INK_HOLD_MS, SMART_INK_STILL_PX } from '../src/utils/holdToShape.js';

const path = (vertices) => vertices.map(([x, y]) => ({ x, y }));

test('hold settings use 450 ms, 6 px and an opt-out preference', () => {
  assert.equal(SMART_INK_HOLD_MS, 450);
  assert.equal(SMART_INK_STILL_PX, 6);
  assert.equal(isHoldToShapeEnabled(), true);
  setHoldToShapeEnabled(false);
  assert.equal(isHoldToShapeEnabled(), false);
  setHoldToShapeEnabled(true);
  assert.equal(isHoldToShapeEnabled(), true);
});

test('recognizes an arrow with a shaft and two wings, from either wing order', () => {
  for (const side of [-1, 1]) {
    const points = path([[0, 0], [50, 1], [100, 0], [78, side * 18], [100, 0], [78, -side * 18]]);
    const fit = fitStroke(points);
    assert.equal(fit?.kind, 'arrow');
    assert.deepEqual(fit.end, { x: 100, y: 0 });
    assert.equal(fittedPreviewPoints(fit).length, 5);
  }
});

test('fits a triangle drawn from a corner or from the middle of an edge', () => {
  for (const points of [
    path([[0, 80], [50, 0], [100, 80], [0, 80]]),
    path([[50, 80], [0, 80], [50, 0], [100, 80], [50, 80]]),
  ]) {
    const fit = fitStroke(points);
    assert.equal(fit?.kind, 'triangle');
    assert.equal(fit.vertices.length, 3);
    const preview = fittedPreviewPoints(fit);
    assert.deepEqual(preview[0], preview.at(-1));
  }
});

test('fits lines, rectangles, circles and ellipses, while scribbles remain ink', () => {
  assert.equal(fitStroke(path([[1, 2], [50, 50], [100, 100]])).kind, 'line');
  assert.equal(fitStroke(path([[0, 0], [100, 0], [100, 70], [0, 70], [0, 0]])).kind, 'rect');
  for (const ry of [40, 70]) {
    const oval = Array.from({ length: 81 }, (_, n) => ({
      x: 70 * Math.cos(n * Math.PI / 40), y: ry * Math.sin(n * Math.PI / 40),
    }));
    assert.equal(fitStroke(oval).kind, 'ellipse');
    assert.equal(fitStroke([...oval, ...oval]), null);
  }
  assert.equal(fitStroke(path([[0, 0], [70, 55], [0, 55], [70, 0], [0, 0]])), null);
});

test('the SVG layer clears the dwell timer and repaints the preview on tool switch and blur', async () => {
  const source = await readFile(new URL('../src/components/SVGAnnotationLayer.jsx', import.meta.url), 'utf8');
  assert.match(source, /const resetSmartInk = useCallback\(\(\) => \{[^}]+clearTimeout\(ink\.timer\)/);
  const cleanup = source.slice(source.indexOf('const clearSmartInkPreview'), source.indexOf('// UX 2026-10-02 (owner Test 15)'));
  assert.match(cleanup, /resetSmartInk\(\);[\s\S]+if \(hadPreview\) \{\s+setShapeCreation/);
  assert.match(cleanup, /clearSmartInkPreview\(\);\s+window\.addEventListener\('blur', clearSmartInkPreview\)/);
  assert.match(cleanup, /removeEventListener\('blur', clearSmartInkPreview\);\s+\}, \[activeTool,/);
});
