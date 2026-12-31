import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isHoldToShapeEnabled, setHoldToShapeEnabled } from '../src/utils/holdToShapeSetting.js';
import { fitStroke, fittedPreviewPoints,
  SMART_INK_HOLD_MS, SMART_INK_STILL_PX, createHoldWatch } from '../src/utils/holdToShape.js';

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

test('the pen rests while it stays within 6 px of where it is, shake and all', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let rests = 0;
  let shape = true;
  const watch = createHoldWatch(() => { rests += 1; return shape; });
  const draw = (from) => { for (let i = 0; i < 40; i += 1) { watch.move(from + i * 10, 0); t.mock.timers.tick(16); } };
  // Time goes by in steps, as on a phone that is awake to see it.
  const pass = (ms) => { for (let i = 0; i < ms; i += 5) t.mock.timers.tick(5); };
  draw(0);
  assert.equal(rests, 0, 'a moving pen never rests');
  // A 2 px shake after the stroke does not start the wait again.
  for (let i = 0; i < 26; i += 1) { watch.move(390 + (i % 2 ? 2 : -2), i % 3 ? 1 : -1); t.mock.timers.tick(16); }
  assert.equal(rests, 0);
  t.mock.timers.tick(40);
  assert.equal(rests, 1);
  watch.stop();

  // A mouse that stops dead sends nothing more; a rest that made no shape waits for the next one.
  shape = false;
  draw(0);
  pass(450);
  assert.equal(rests, 2);
  watch.move(391, 1);
  pass(2000);
  assert.equal(rests, 2);
  draw(400);
  pass(450);
  assert.equal(rests, 3);

  draw(0);
  watch.stop();
  pass(2000);
  assert.equal(rests, 3, 'nothing after the pen lifts');
});

test('time in which a busy phone could not look at the pen is no rest', async () => {
  let rests = 0;
  const watch = createHoldWatch(() => { rests += 1; return true; });
  const busy = (ms) => { for (const end = Date.now() + ms; Date.now() < end;); };
  const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
  watch.move(0, 0);
  watch.move(200, 0);
  busy(700);
  // The pen lifted long ago; the app hears of it only after its next look.
  await wait(100);
  assert.equal(rests, 0);
  watch.stop();
  await wait(500);
  assert.equal(rests, 0);

  watch.move(0, 0);
  watch.move(200, 0);
  busy(200);
  await wait(700);
  assert.equal(rests, 1, 'a pen that does rest still makes its shape');
  watch.stop();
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

test('the SVG layer stops the rest watch and repaints the preview on tool switch and blur', async () => {
  const source = await readFile(new URL('../src/components/SVGAnnotationLayer.jsx', import.meta.url), 'utf8');
  assert.match(source, /const resetSmartInk = useCallback\(\(\) => \{[^}]+ink\.watch\?\.stop\(\)/);
  const cleanup = source.slice(source.indexOf('const clearSmartInkPreview'), source.indexOf('// UX 2026-10-02 (owner Test 15)'));
  assert.match(cleanup, /resetSmartInk\(\);[\s\S]+if \(hadPreview\) \{\s+setShapeCreation/);
  assert.match(cleanup, /clearSmartInkPreview\(\);\s+window\.addEventListener\('blur', clearSmartInkPreview\)/);
  assert.match(cleanup, /removeEventListener\('blur', clearSmartInkPreview\);\s+\}, \[activeTool,/);
});
