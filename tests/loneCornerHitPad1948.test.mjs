// #1948: on a small selected mark the lone 'br' grabber's 44 px touch pad,
// centred on the corner, covered the mark's middle, so a press there to MOVE
// the mark started a resize and saved the wrong bounds. The lone pad now slides
// outward and leaves the middle to the mark.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loneCornerHitPadRect } from '../src/utils/handleHitPad.js';

const inside = (r, p) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;

test('a 44 px pad on a small mark no longer reaches its middle', () => {
  // A 14 px marker in a 20 px frame (3 px padding each side), touch pad 44.
  const box = { x: 0, y: 0, w: 20, h: 20 };
  const corner = { x: box.w, y: box.h };
  const rect = loneCornerHitPadRect({ id: 'br', pos: corner, size: 44, boxWidth: box.w, boxHeight: box.h, minReach: 6 });
  assert.equal(rect.width, 44, 'the target keeps its full size');
  assert.equal(rect.height, 44);
  assert.ok(inside(rect, corner), 'the corner itself still resizes');
  assert.ok(!inside(rect, { x: 10, y: 10 }), 'the middle is left to the mark');
  // It reaches only the visible dot's radius in from the corner here.
  assert.equal(rect.x, corner.x - 6);
  assert.equal(rect.y, corner.y - 6);
});

test('the pad reaches a quarter of the frame in, never past the middle', () => {
  const rect = loneCornerHitPadRect({ id: 'br', pos: { x: 60, y: 40 }, size: 44, boxWidth: 60, boxHeight: 40, minReach: 6 });
  assert.equal(rect.x, 60 - 15);
  assert.equal(rect.y, 40 - 10);
  assert.ok(!inside(rect, { x: 30, y: 20 }));
});

test('on a frame big enough, the pad sits centred on the corner as before', () => {
  const rect = loneCornerHitPadRect({ id: 'br', pos: { x: 200, y: 200 }, size: 44, boxWidth: 200, boxHeight: 200, minReach: 6 });
  assert.deepEqual(rect, { x: 178, y: 178, width: 44, height: 44 });
});

test('a floor, when given, keeps a least reach in from the corner', () => {
  const rect = loneCornerHitPadRect({ id: 'br', pos: { x: 4, y: 4 }, size: 44, boxWidth: 4, boxHeight: 4, minReach: 6 });
  assert.equal(rect.x, 4 - 6);
  assert.ok(inside(rect, { x: 4 - 6, y: 4 - 6 }));
});

test('zoomed out, a tiny frame: the pad reaches only a quarter in, still covering the corner', () => {
  // A ~15 px marker zoomed out, frame 16 px: reach 4, middle (8, 8) is clear.
  const rect = loneCornerHitPadRect({ id: 'br', pos: { x: 16, y: 16 }, size: 44, boxWidth: 16, boxHeight: 16 });
  assert.equal(rect.x, 16 - 4);
  assert.equal(rect.y, 16 - 4);
  assert.ok(inside(rect, { x: 16, y: 16 }));
  assert.ok(!inside(rect, { x: 8, y: 8 }));
  assert.ok(!inside(rect, { x: 11, y: 11 }), 'even the inner part of a big dot is left to the mark');
});

test('other corners slide away from the mark too', () => {
  const tl = loneCornerHitPadRect({ id: 'tl', pos: { x: 0, y: 0 }, size: 44, boxWidth: 20, boxHeight: 20, minReach: 6 });
  assert.deepEqual(tl, { x: 6 - 44, y: 6 - 44, width: 44, height: 44 });
  assert.ok(!inside(tl, { x: 10, y: 10 }));
});

test('the overlay uses it only for a lone corner grabber', () => {
  const overlay = readFileSync(new URL('../src/components/SVGSelectionOverlay.jsx', import.meta.url), 'utf8');
  assert.match(overlay, /import \{ loneCornerHitPadRect, resolveHandleHitPadPageSize \} from '\.\.\/utils\/handleHitPad\.js';/);
  assert.match(overlay, /const loneCornerPad = resizeHandleSpacing === undefined;/);
  assert.match(overlay, /loneCornerPad && cornerHandles\.includes\(id\)\s*\? loneCornerHitPadRect\(\{ id, pos, size, boxWidth: boxW, boxHeight: boxH \}\)/);
  // Crowded pads (two or more grabbers) keep the centred square.
  assert.match(overlay, /: \{ x: pos\.x - size \/ 2, y: pos\.y - size \/ 2, width: size, height: size \};/);
});

test('when the visible dot would reach past a quarter of a lone frame, it lets presses through', () => {
  const overlay = readFileSync(new URL('../src/components/SVGSelectionOverlay.jsx', import.meta.url), 'utf8');
  assert.match(overlay, /const cornerDotTakesPress = !loneCornerPad\s*\|\| handleMetrics\.cornerR <= Math\.min\(boxW, boxH\) \/ 4;/);
  assert.match(overlay, /pointerEvents: cornerDotTakesPress \? 'auto' : 'none',/);
});
