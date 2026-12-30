// Owner 2026-12-30 (KAL-1063): "the move and rotate handles need to be next to
// each other always". One pair: same line, same gap, whatever the pick, the
// turn or the zoom, and it goes above the frame or slides as one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOX_MOVE_GRIP_HIT_PX } from '../src/utils/boxDragMove.js';
import { HANDLE_PAIR_SPOTS, counterGripPlaces, handlePairGap, handlePairPlaces, pickHandlePairPlace } from '../src/utils/moveGripRoom.js';

import { grabberSpotFree } from '../src/utils/rotateGrabberRoom.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
// A frame 100 px tall with its middle at (200, 300), handles 36 px off it.
const frame = { top: { x: 200, y: 250 }, bottom: { x: 200, y: 350 }, offset: 36 };
const gap = handlePairGap({ inverseScale: 1 });
const pair = handlePairPlaces({ ...frame, gap });
const pick = (spotFree, more = {}) => pair[pickHandlePairPlace({ places: pair, radius: 12, spotFree, ...more })];

test('every spot keeps rotate on the left, Move on the right, level, one gap apart', () => {
  assert.equal(pair.length, HANDLE_PAIR_SPOTS.length);
  for (const { rotate, move } of pair) {
    assert.equal(move.y, rotate.y);
    assert.equal(move.x - rotate.x, gap);
  }
});

test('in the open the pair hangs below the frame, about its middle', () => {
  assert.deepEqual(pick(() => true), {
    above: false, edge: frame.bottom, rotate: { x: 200 - gap / 2, y: 386 }, move: { x: 200 + gap / 2, y: 386 },
  });
});

test('a bar over the foot sends BOTH above, also when it covers only one of them', () => {
  assert.equal(pick((x, y) => y < 360).above, true);
  const corner = pick((x, y) => !(y > 360 && x > 150));
  assert.equal(corner.above, true);
  assert.equal(corner.rotate.y, corner.move.y);
});

test('near the view edge the pair slides along the frame as one', () => {
  const right = pick((x) => x < 205);
  assert.deepEqual([right.above, right.move.x], [false, 200]);
  const left = pick((x) => x > 195);
  assert.deepEqual([left.above, left.rotate.x], [false, 200]);
});

test('no free spot: it stays where it is, still a pair', () => {
  assert.equal(pick(() => false, { current: 3 }), pair[3]);
});

test('one handle alone stands in the middle', () => {
  const rotateOnly = handlePairPlaces({ ...frame, gap, move: false });
  assert.deepEqual([rotateOnly[0].rotate, rotateOnly[0].move], [{ x: 200, y: 386 }, null]);
  assert.deepEqual([rotateOnly[1].rotate, rotateOnly[1].above], [{ x: 200, y: 214 }, true]);
  const moveOnly = handlePairPlaces({ ...frame, gap, rotate: false });
  assert.deepEqual([moveOnly[0].rotate, moveOnly[0].move], [null, { x: 200, y: 386 }]);
});

test('a finger\'s two catch areas never meet, at any zoom', () => {
  for (const inverseScale of [0.25, 1, 2, 3, 6, 12]) {
    const handleScale = Math.min(inverseScale, 3);
    const reach = (BOX_MOVE_GRIP_HIT_PX / 2) * inverseScale + 18 * handleScale;
    assert.ok(handlePairGap({ inverseScale, handleScale }) >= reach, `inverseScale ${inverseScale}`);
  }
  assert.equal(gap, 40);
});

test('a counter pin: the grip stands level with its rotate handle, never on the pin', () => {
  const centre = { x: 0, y: 0 };
  for (let angle = 0; angle < 360; angle += 15) {
    const rad = (angle * Math.PI) / 180;
    const rotate = { x: Math.cos(rad) * 40, y: Math.sin(rad) * 40 };
    const places = counterGripPlaces({ centre, rotate, gap, clearance: 30 });
    for (const { move } of places) {
      assert.ok(Math.abs(Math.hypot(move.x - rotate.x, move.y - rotate.y) - gap) < 1e-9);
      assert.ok(Math.hypot(move.x, move.y) >= 30, `angle ${angle}`);
    }
  }
  const up = counterGripPlaces({ centre, rotate: { x: 0, y: -40 }, gap, clearance: 30 })[0];
  assert.deepEqual(up.move, { x: gap, y: -40 });
});

test('only HandlePair draws a rotate handle or a Move grip on a selection frame', () => {
  const overlay = read('src/components/SVGSelectionOverlay.jsx');
  const layer = read('src/components/SVGAnnotationLayer.jsx');
  assert.match(overlay, /<RotateMoveHandles/);
  assert.doesNotMatch(overlay, /data-rotation-handle="mtr"/);
  assert.doesNotMatch(layer, /data-box-move-grip="true"/);
  // Ready, not idle: the pair holds its place through a drag.
  assert.match(layer, /<MoveGripProvider press=\{boxDragMoveReady && boxDragKind === 'grip' \? pressMoveGrip : null\}>/);
  const css = read('src/styles.css');
  assert.match(css, /\[data-handle-pair\] \{\n {2}--pair-handle-k: calc\(var\(--handle-zoom-k, 1\) \/ var\(--move-grip-zoom-k, 1\)\);\n {2}transform: scale\(var\(--move-grip-zoom-k, 1\)\);/);
});

test('a bar over half a handle covers it', () => {
  const page = { closest: () => null };
  const bar = { closest: () => null };
  const viewer = { contains: (el) => el === page, getBoundingClientRect: () => ({ top: 0, bottom: 800, left: 0, right: 390 }) };
  const doc = { elementsFromPoint: (_x, y) => (y < 60 ? [bar, page] : [page]) };
  assert.equal(grabberSpotFree(doc, viewer, 200, 66, 12), false);
  assert.equal(grabberSpotFree(doc, viewer, 200, 73, 12), true);
});
