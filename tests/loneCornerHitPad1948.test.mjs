// #1948: on a small selected mark the lone 'br' grabber's 44 px touch pad,
// centred on the corner, covered the mark's middle, so a press there to MOVE
// the mark started a resize and saved the wrong bounds. The lone pad now slides
// outward and leaves the middle to the mark.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loneCornerHitPadRect, loneCornerPressMovesMark } from '../src/utils/handleHitPad.js';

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

test('other corners slide away from the mark too', () => {
  const tl = loneCornerHitPadRect({ id: 'tl', pos: { x: 0, y: 0 }, size: 44, boxWidth: 20, boxHeight: 20, minReach: 6 });
  assert.deepEqual(tl, { x: 6 - 44, y: 6 - 44, width: 44, height: 44 });
  assert.ok(!inside(tl, { x: 10, y: 10 }));
});

test('the overlay uses it only for a lone corner grabber', () => {
  const overlay = readFileSync(new URL('../src/components/SVGSelectionOverlay.jsx', import.meta.url), 'utf8');
  assert.match(overlay, /import \{ loneCornerHitPadRect, loneCornerPressMovesMark, resolveHandleHitPadPageSize \} from '\.\.\/utils\/handleHitPad\.js';/);
  assert.match(overlay, /const loneCornerPad = resizeHandleSpacing === undefined;/);
  assert.match(overlay, /loneCornerPad && cornerHandles\.includes\(id\)\s*\? loneCornerHitPadRect\(\{ id, pos, size, boxWidth: boxW, boxHeight: boxH, minReach: handleMetrics\.cornerR \}\)/);
  // Crowded pads (two or more grabbers) keep the centred square.
  assert.match(overlay, /: \{ x: pos\.x - size \/ 2, y: pos\.y - size \/ 2, width: size, height: size \};/);
});

// Codex retest of the first two passes: zoomed out, the corner DOT itself
// covers a tiny marker's middle, so the pad's place alone cannot fix it. The
// press is now judged by where it lands, whatever element caught it.
test('zoomed out, a press on the middle moves the mark even under the dot', () => {
  // A 12 unit frame; the dot (radius 8) covers the middle (6, 6).
  const box = { x: 0, y: 0, width: 12, height: 12 };
  const corner = { x: 12, y: 12 };
  assert.equal(loneCornerPressMovesMark({ point: { x: 6, y: 6 }, corner, box, reach: 22 }), true, 'middle moves');
  assert.equal(loneCornerPressMovesMark({ point: { x: 3, y: 4 }, corner, box, reach: 22 }), true, 'far side moves');
  assert.equal(loneCornerPressMovesMark({ point: { x: 12, y: 12 }, corner, box, reach: 22 }), false, 'the dot middle resizes');
  assert.equal(loneCornerPressMovesMark({ point: { x: 10, y: 9 }, corner, box, reach: 22 }), false, 'the corner side resizes');
  assert.equal(loneCornerPressMovesMark({ point: { x: 16, y: 15 }, corner, box, reach: 22 }), false, 'outside the mark resizes');
});

test('at fit, the corner dot resizes and the middle moves', () => {
  const box = { x: 0, y: 0, width: 40, height: 30 };
  const corner = { x: 40, y: 30 };
  assert.equal(loneCornerPressMovesMark({ point: { x: 20, y: 15 }, corner, box, reach: 22 }), true);
  assert.equal(loneCornerPressMovesMark({ point: { x: 39, y: 29 }, corner, box, reach: 22 }), false);
  // Past the pad's reach, even on the corner side, the mark moves.
  assert.equal(loneCornerPressMovesMark({ point: { x: 31, y: 16 }, corner, box, reach: 5.5 }), true);
});

test('no point (no screen matrix) keeps the old resize', () => {
  const box = { x: 0, y: 0, width: 12, height: 12 };
  assert.equal(loneCornerPressMovesMark({ point: null, corner: { x: 12, y: 12 }, box, reach: 22 }), false);
});

test('the dot and the pad both judge the press, and a marker moves on a middle press', () => {
  const overlay = readFileSync(new URL('../src/components/SVGSelectionOverlay.jsx', import.meta.url), 'utf8');
  assert.match(overlay, /onBodyPress = null,/);
  assert.match(overlay, /!cornerHandles\.includes\(id\) \|\| typeof onBodyPress !== 'function'\) return resize;/);
  assert.match(overlay, /getScreenCTM\?\.\(\)/);
  assert.equal((overlay.match(/onPointerDown=\{cornerPressHandler\(id\)\}/g) || []).length, 2, 'pad and dot');
  assert.doesNotMatch(overlay, /cornerDotTakesPress/);
  const layer = readFileSync(new URL('../src/components/SVGAnnotationLayer.jsx', import.meta.url), 'utf8');
  assert.match(layer, /onBodyPress=\{\(e\) => handleSurveyMarkerPointerDown\(e, entry\)\}/);
});
