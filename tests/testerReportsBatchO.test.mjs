// Tester reports, batch O (Nov 30): the 45-tool ship blockers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { penWidthFactors, smoothPenInputPoints } from '../src/utils/penTypes.js';

// A slow diagonal mouse drag at a low zoom: whole-pixel steps, alternately
// sideways and down (1.63 pt per screen pixel at 46%).
function pixelStaircase(steps, px = 1.63) {
  const points = [{ x: 0, y: 0, t: 0 }];
  for (let i = 1; i <= steps; i += 1) {
    const last = points[points.length - 1];
    points.push(i % 2 ? { x: last.x + px, y: last.y, t: i * 8 } : { x: last.x, y: last.y + px, t: i * 8 });
  }
  return points;
}

// Distance of each point from the straight diagonal the drag follows.
const offDiagonal = (points) => points.map((p) => Math.abs(p.x - p.y) / Math.SQRT2);

test('#1620: a pixel staircase becomes a smooth line before the ink is built', () => {
  const raw = pixelStaircase(40);
  const middle = (list) => list.slice(4, -4);
  // How far the points zigzag about their own line (a steady offset is fine).
  const zigzag = (list) => Math.max(...list) - Math.min(...list);
  const before = zigzag(middle(offDiagonal(raw)));
  const after = zigzag(middle(offDiagonal(smoothPenInputPoints(raw))));
  // The raw staircase zigzags ~1.15 pt; smoothed, it runs straight.
  assert.ok(before > 1, `before ${before}`);
  assert.ok(after < 0.05, `after ${after} vs before ${before}`);
  // Calligraphy's width along it stays even.
  const factors = penWidthFactors(smoothPenInputPoints(raw), 'calligraphy', 3).slice(8, -8);
  assert.ok(Math.max(...factors) - Math.min(...factors) < 0.05);
});

test('#1620: smoothing keeps the ends, the point count and the other fields', () => {
  const raw = pixelStaircase(10).map((p) => ({ ...p, p: 0.5, k: 'mouse' }));
  const out = smoothPenInputPoints(raw);
  assert.equal(out.length, raw.length);
  assert.deepEqual(out[0], raw[0]);
  assert.deepEqual(out.at(-1), raw.at(-1));
  assert.equal(out[5].t, raw[5].t);
  assert.equal(out[5].k, 'mouse');
  // A straight line stays straight.
  const line = [0, 1, 2, 3, 4].map((i) => ({ x: i * 5, y: i * 2 }));
  for (const [i, p] of smoothPenInputPoints(line).entries()) {
    assert.ok(Math.abs(p.x - line[i].x) < 1e-9 && Math.abs(p.y - line[i].y) < 1e-9);
  }
});

test('#1641: a clicked page thumbnail stays the pick (and the Shift-click anchor) until the user moves the view', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/sidebar/PagesPanel.jsx', import.meta.url), 'utf8');
  assert.match(src, /clickedPickRef\.current = key \? \{ key \} : null;/);
  assert.match(src, /const holdClicked = holdsClickedPick\(clicked, key\);/);
  assert.match(src, /if \(holdClicked && live\.length === 1 && live\[0\] === clicked\.key\) return pruned;/);
  assert.doesNotMatch(src, /CLICKED_PICK_HOLD_MS/);
});
