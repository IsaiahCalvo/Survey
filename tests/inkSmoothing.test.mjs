import test from 'node:test';
import assert from 'node:assert/strict';
import { smoothInkCenterline } from '../src/utils/inkSmoothing.js';
import { buildFreehandCommitJSON } from '../src/utils/annotationCreationCommit.js';

function maxTurn(pts) {
  let max = 0;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    let t = Math.abs(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)) * (180 / Math.PI);
    if (t > 180) t = 360 - t;
    max = Math.max(max, t);
  }
  return max;
}

// A quick finger circle on a phone: 22 samples at 60 a second.
const circle = Array.from({ length: 23 }, (_, i) => {
  const a = (i / 22) * 2 * Math.PI;
  return { x: 100 + 45 * Math.cos(a), y: 100 + 45 * Math.sin(a) };
});

test('a quick finger circle draws as a curve, not a polygon of samples (Drawboard phone ink)', () => {
  assert.ok(maxTurn(circle) > 16);
  const smooth = smoothInkCenterline(circle);
  assert.ok(maxTurn(smooth) < 5, `max bend ${maxTurn(smooth)}`);
  for (const p of smooth) assert.ok(Math.abs(Math.hypot(p.x - 100, p.y - 100) - 45) < 0.5);
});

test('the curve passes through every sample in order', () => {
  const smooth = smoothInkCenterline(circle);
  let from = 0;
  for (const s of circle) {
    const at = smooth.findIndex((p, i) => i >= from && p.x === s.x && p.y === s.y);
    assert.ok(at >= from);
    from = at + 1;
  }
});

test('a zigzag keeps its sharp tips and straight legs', () => {
  const zig = [];
  for (let t = 0; t < 3; t += 1) {
    for (let i = 0; i < 3; i += 1) zig.push({ x: t * 40 + (20 * i) / 3, y: (60 * i) / 3 });
    for (let i = 0; i < 3; i += 1) zig.push({ x: t * 40 + 20 + (20 * i) / 3, y: 60 - (60 * i) / 3 });
  }
  zig.push({ x: 120, y: 0 });
  const smooth = smoothInkCenterline(zig);
  for (const p of smooth) assert.ok(p.y >= -1e-9 && p.y <= 60 + 1e-9);
  assert.ok(smooth.some((p) => p.x === 20 && p.y === 60));
});

test('a straight run and a dot are left alone', () => {
  const line = Array.from({ length: 20 }, (_, i) => ({ x: i * 3, y: i * 1.5 }));
  assert.equal(smoothInkCenterline(line).length, 20);
  assert.deepEqual(smoothInkCenterline([{ x: 1, y: 2 }]), [{ x: 1, y: 2 }]);
});

test('a saved pen and highlighter stroke keep the smooth centerline the preview drew', () => {
  for (const tool of ['pen', 'highlighter']) {
    const json = buildFreehandCommitJSON({
      tool, id: `${tool}-1`, points: circle, strokeColor: '#d32f2f', strokeOpacity: 100,
      highlightColor: '#ffeb3b', strokeWidth: 3,
    });
    assert.ok(json.paperCenterline.length > circle.length);
    assert.ok(maxTurn(json.paperCenterline) < 5, `${tool} saved bend ${maxTurn(json.paperCenterline)}`);
  }
});

test('the highlighter strip leads with highlighter colours before the flag answer arrives (KAL-965)', async () => {
  const { isFeatureOn } = await import('../src/featureFlags.js');
  const { quickColoursForTool } = await import('../src/utils/quickStylePresets.js');
  const empty = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const on = isFeatureOn('tool-quick-colours', { storage: empty, env: {} });
  assert.equal(on, true);
  assert.deepEqual([...quickColoursForTool('highlighter', on).colours], ['#FFFF00', '#22C55E', '#F472B6']);
});
