import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fitStroke, fittedPreviewPoints, keepFitOnPage } from '../src/utils/holdToShape.js';
import { adjustHeldShape } from '../src/utils/heldShapeAdjust.js';

const { strokes } = JSON.parse(readFileSync(new URL('./fixtures/drawn-shape-strokes.json', import.meta.url), 'utf8'));
const pointsOf = (flat) => Array.from({ length: flat.length / 2 }, (_, i) => ({ x: flat[i * 2], y: flat[i * 2 + 1] }));
const readAs = (set, kind) => strokes[set].filter((s) => (fitStroke(pointsOf(s))?.kind ?? null) === kind).length;

// A stroke through the corners with a hand's wobble, a point every few px.
const drawn = (corners) => {
  const out = [];
  for (let i = 1; i < corners.length; i += 1) {
    const [a, b] = [corners[i - 1], corners[i]];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
    for (let s = i === 1 ? 0 : 1; s <= n; s += 1) {
      const k = out.length;
      out.push({ x: a[0] + (b[0] - a[0]) * s / n + Math.sin(k * 0.7) * 1.2, y: a[1] + (b[1] - a[1]) * s / n + Math.cos(k * 0.9) * 1.2 });
    }
  }
  return out;
};
const turned = (points, deg, c = { x: 200, y: 200 }) => {
  const r = deg * Math.PI / 180;
  return points.map(([x, y]) => [c.x + (x - c.x) * Math.cos(r) - (y - c.y) * Math.sin(r), c.y + (x - c.x) * Math.sin(r) + (y - c.y) * Math.cos(r)]);
};
const ring = (n, r, start = -90) => Array.from({ length: n + 1 }, (_, i) => {
  const t = (start + i * 360 / n) * Math.PI / 180;
  return [200 + r * Math.cos(t), 200 + r * Math.sin(t)];
});
const oval = (a, b) => Array.from({ length: 61 }, (_, i) => [200 + a * Math.cos(i * Math.PI / 30), 200 + b * Math.sin(i * Math.PI / 30)]);

// 20 real strokes of each, drawn by 160 people. A change that lowers a floor is a worse reader.
for (const [set, kind, floor] of [
  ['line', 'line', 18], ['circle', 'ellipse', 18], ['square', 'rect', 20], ['triangle', 'triangle', 18],
  ['hexagon', 'polygon', 14], ['squiggle', null, 19], ['zigzag', null, 20], ['hurricane', null, 20],
]) {
  test(`reads real ${set} strokes ${kind ? `as ${kind}` : 'as ink'}`, () => {
    assert.equal(strokes[set].length, 20);
    const good = readAs(set, kind);
    assert.ok(good >= floor, `${good} of 20, needs ${floor}`);
  });
}

test('a tilted box and a tilted oval keep their turn', () => {
  const box = fitStroke(drawn(turned([[100, 150], [300, 150], [300, 250], [100, 250], [100, 150]], 30)));
  assert.equal(box.kind, 'rect');
  assert.ok(Math.abs(box.angle - 30) < 3, `${box.angle}`);
  assert.ok(Math.abs(box.end.x - box.start.x - 200) < 10 && Math.abs(box.end.y - box.start.y - 100) < 10);
  const egg = fitStroke(drawn(turned(oval(110, 60), 40)));
  assert.equal(egg.kind, 'ellipse');
  assert.ok(Math.abs(egg.angle - 40) < 4, `${egg.angle}`);
});

test('a near level box is level, a near circle is a circle, a near square is a square', () => {
  const box = fitStroke(drawn(turned([[100, 150], [300, 150], [300, 250], [100, 250], [100, 150]], 5)));
  assert.equal(box.angle, undefined);
  const circle = fitStroke(drawn(oval(100, 95)));
  assert.equal(circle.end.x - circle.start.x, circle.end.y - circle.start.y);
  const square = fitStroke(drawn([[100, 100], [200, 100], [200, 206], [100, 206], [100, 100]]));
  assert.equal(square.kind, 'rect');
  assert.ok(Math.abs((square.end.x - square.start.x) - (square.end.y - square.start.y)) < 1e-9);
});

test('a diamond, a pentagon and a hexagon come out even', () => {
  const diamond = fitStroke(drawn([[200, 100], [270, 200], [200, 300], [130, 200], [200, 100]]));
  assert.equal(diamond.kind, 'polygon');
  assert.equal(diamond.vertices.length, 4);
  assert.equal(new Set(diamond.vertices.map((p) => Math.round(p.x))).size, 3, 'its points sit on one plumb and one level line');
  for (const n of [5, 6]) {
    const fit = fitStroke(drawn(ring(n, 90)));
    assert.equal(fit.kind, 'polygon');
    assert.equal(fit.vertices.length, n);
    const sides = fit.vertices.map((p, i) => Math.hypot(p.x - fit.vertices[(i + 1) % n].x, p.y - fit.vertices[(i + 1) % n].y));
    assert.ok(Math.max(...sides) - Math.min(...sides) < 1e-6);
    assert.deepEqual(fittedPreviewPoints(fit)[0], fittedPreviewPoints(fit).at(-1));
  }
});

test('running past the start, or stopping short of it, still reads as the shape', () => {
  const past = drawn([[100, 100], [300, 100], [300, 220], [100, 220], [100, 100], [130, 98]]);
  assert.equal(fitStroke(past).kind, 'rect');
  const short = drawn([[100, 100], [300, 100], [300, 220], [100, 220], [100, 130]]);
  assert.equal(fitStroke(short).kind, 'rect');
});

test('reads an arrow at any turn, with either wing first', () => {
  for (const deg of [0, 37, 90, 200]) for (const side of [1, -1]) {
    const fit = fitStroke(drawn(turned([[100, 200], [300, 200], [275, 200 + 18 * side], [300, 200], [275, 200 - 18 * side]], deg)));
    assert.equal(fit?.kind, 'arrow', `${deg} ${side}`);
  }
});

test('size is judged by what the hand drew, at any zoom', () => {
  const small = drawn([[0, 0], [12, 0], [12, 9], [0, 9], [0, 0]]);
  assert.equal(fitStroke(small), null);
  const box = drawn([[100, 100], [220, 100], [220, 190], [100, 190], [100, 100]]);
  const at8 = box.map((p) => ({ x: p.x / 8, y: p.y / 8 })); // drawn zoomed in to 800%
  assert.equal(fitStroke(at8, { scale: 8 }).kind, 'rect');
  assert.equal(fitStroke(at8, { scale: 1 }), null);
});

test('bad points never throw', () => {
  assert.equal(fitStroke(null), null);
  assert.equal(fitStroke([{ x: 1, y: 1 }, { x: NaN, y: 2 }, null]), null);
  assert.equal(fitStroke(Array.from({ length: 50 }, () => ({ x: 5, y: 5 }))), null);
  assert.equal(fitStroke(drawn([[0, 0], [100, 0]]), { scale: 0 }).kind, 'line');
});

test('a tidied shape by the edge is moved onto the page', () => {
  const box = { kind: 'rect', start: { x: -4, y: 10 }, end: { x: 60, y: 104 } };
  const next = keepFitOnPage(box, 200, 100);
  assert.deepEqual([next.start, next.end], [{ x: 0, y: 6 }, { x: 64, y: 100 }]);
  const tri = keepFitOnPage({ kind: 'triangle', vertices: [{ x: -2, y: 5 }, { x: 50, y: 5 }, { x: 20, y: 40 }] }, 200, 100);
  assert.equal(tri.vertices[0].x, 0);
  assert.equal(keepFitOnPage(null, 200, 100), null);
  const inside = { kind: 'line', start: { x: 1, y: 1 }, end: { x: 9, y: 9 } };
  assert.equal(keepFitOnPage(inside, 200, 100), inside);
});

test('a held polygon grows about its middle and keeps its way up', () => {
  const fit = fitStroke(drawn(ring(6, 90)));
  const middle = { x: 200, y: 200 };
  const grab = { x: 200, y: 110 };
  const next = adjustHeldShape(fit, grab, { x: 203, y: 65 });
  const reach = (p) => Math.hypot(p.x - middle.x, p.y - middle.y);
  assert.ok(Math.abs(reach(next.vertices[0]) / reach(fit.vertices[0]) - 1.5) < 0.05);
  const way = (p) => Math.atan2(p.y - middle.y, p.x - middle.x);
  assert.ok(Math.abs(way(next.vertices[0]) - way(fit.vertices[0])) < 0.02);
});
