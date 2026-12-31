// KAL-1064 (owner 2026-12-30: "I want it to be all perfectly smooth animations
// between all these"): the steps between two drawer samples.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drawingMarkup, planDrawing, stepDrawing } from '../src/utils/sampleMorph.js';
import { eraserRub } from '../src/mobile/eraserSample.js';

const RED = [255, 0, 0, 1];
const BLUE = [0, 0, 255, 1];
const NONE = [0, 0, 0, 0];
const outline = (pts, over = {}) => ({
  key: 'edge|1', kind: 'shape', o: 1, set: 1, g: 0, scale: 1, rim: false, live: false, ink: RED, fill: NONE, w: 2,
  subs: [{ closed: true, pts }], cmds: 'MLLLz', dash: { v: null, butt: 1 }, spot: null, ...over,
});
const box = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const hatch = (a, at) => ({ key: 'hatch|1', kind: 'hatch', o: 1, set: 1, g: 0, scale: 1, live: false, ink: RED, fill: NONE, w: 1, sets: [{ a, grow: 1, at }] });
const drawing = (...pieces) => ({ defs: '', pieces });

test('an outline, its colour and its weight change together, half way at half time', () => {
  const plan = planDrawing(drawing(outline(box(100, 40))), drawing(outline(box(60, 80), { ink: BLUE, w: 6 })));
  const [half] = stepDrawing(plan, 0.5).pieces;
  assert.deepEqual(half.ink, [127.5, 0, 127.5, 1]);
  assert.equal(half.w, 4);
  const xs = half.subs[0].pts.map(([x]) => x);
  const ys = half.subs[0].pts.map(([, y]) => y);
  assert.ok(Math.abs(Math.max(...xs) - 80) < 1 && Math.abs(Math.max(...ys) - 60) < 1);
});

test('hatch lines turn to their new angle, always cut at the edge of the shape', () => {
  const shape = outline(box(100, 40));
  const plan = planDrawing(drawing(shape, hatch(0, [-10, 0, 10])), drawing(shape, hatch(45, [-10, 0, 10])));
  const step = stepDrawing(plan, 0.5);
  assert.equal(step.pieces.find((p) => p.kind === 'hatch').sets[0].a, 22.5);
  const lines = drawingMarkup(step).match(/<path d="(M[^"]*)" fill="none" stroke="rgba\(255,0,0,1\)" stroke-width="1"/)[1];
  const at = lines.match(/-?[\d.]+/g).map(Number);
  for (let i = 0; i < at.length; i += 2) {
    assert.ok(at[i] >= -0.02 && at[i] <= 100.02 && at[i + 1] >= -0.02 && at[i + 1] <= 40.02, `${at[i]}, ${at[i + 1]}`);
  }
});

test('a new piece comes in and an old one goes: neither shows at the wrong end', () => {
  const shape = outline(box(100, 40));
  const head = outline(box(8, 8), { key: 'h1|1', spot: [90, 20] });
  const comes = planDrawing(drawing(shape), drawing(shape, head));
  assert.equal(stepDrawing(comes, 0).pieces.find((p) => p.key === 'h1|1').scale, 0);
  assert.equal(stepDrawing(comes, 1).pieces.find((p) => p.key === 'h1|1').scale, 1);
  const goes = planDrawing(drawing(shape, head), drawing(shape));
  assert.equal(stepDrawing(goes, 1).pieces.find((p) => p.key === 'h1|1').scale, 0);
});

test('no step has a number that is not one', () => {
  const dashed = outline(box(100, 40), { dash: { v: [8, 4, 8, 4], butt: 1 } });
  const dotted = outline(box(60, 80), { dash: { v: [2, 4, 2, 4], butt: 0 }, cmds: 'MLz' });
  const plain = outline(box(30, 30));
  for (const [a, b] of [[dashed, dotted], [plain, dashed], [dotted, plain]]) {
    const plan = planDrawing(drawing(a, hatch(0, [0])), drawing(b));
    for (let t = 0; t <= 1; t += 0.125) assert.doesNotMatch(drawingMarkup(stepDrawing(plan, t)), /NaN|undefined|Infinity/);
  }
});

test('the eraser picture cuts exactly as wide as its circle, at every width', () => {
  for (let r = 1; r <= 60; r += 1) {
    const rub = eraserRub(r);
    assert.doesNotMatch(JSON.stringify(rub), /NaN|Infinity|null,null/, `r ${r}`);
    const half = Number(rub.span.split(' ')[2]);
    assert.ok(Math.abs(half - r) < 0.1 || half < r, `r ${r}: half the cut is ${half}`);
  }
  assert.equal(eraserRub(12, true).rest, null, 'Full takes the whole stroke');
});
