import test from 'node:test';
import assert from 'node:assert/strict';
import { bendAfterChange, bendFollowsBox, calloutBend } from '../src/utils/calloutBend.js';
import {
  calculateCalloutConnection, calloutDrawnBoxHeight, calloutKneeAfter, calloutKneeFollows, newCalloutKnee,
} from '../src/utils/calloutGeometry.js';
import { refitCalloutToText } from '../src/utils/selectedTextFormatting.js';

const W = 612;
const H = 792;
const box = { x: 300, y: 300, width: 120, height: 32 };

test('a new Callout leaves the middle of the side that faces the tip, straight out', () => {
  assert.deepEqual(calloutBend(box, { x: 150, y: 200 }), { x: 282, y: 316 });
  assert.deepEqual(calloutBend(box, { x: 600, y: 200 }), { x: 438, y: 316 });
  assert.deepEqual(calloutBend(box, { x: 380, y: 500 }), { x: 360, y: 350 });
  assert.deepEqual(calloutBend(box, { x: 340, y: 100 }), { x: 360, y: 282 });
});

test('a close tip shortens the leg, and a tip in the box has no bend', () => {
  assert.equal(calloutBend(box, { x: 280, y: 316 }).x, 290);
  assert.equal(calloutBend(box, { x: 275, y: 316 }).x, 286);
  assert.equal(calloutBend(box, { x: 310, y: 310 }), null);
});

test('a tip beside a corner keeps a clear leg, so the line never runs along the box', () => {
  // 5 pt right of the box and 5 pt under it, 65 pt from the middle.
  assert.deepEqual(calloutBend(box, { x: 424, y: 337 }), { x: 360, y: 350 });
  assert.deepEqual(calloutBend({ ...box, height: 120 }, { x: 425, y: 422 }), { x: 438, y: 360 });
});

test('the same picture comes out in every unit', () => {
  const inches = calloutBend({ x: 300 / 72, y: 300 / 72, width: 120 / 72, height: 32 / 72 }, { x: 150 / 72, y: 200 / 72 }, 1 / 72);
  assert.ok(Math.abs(inches.x * 72 - 282) < 1e-9 && Math.abs(inches.y * 72 - 316) < 1e-9);
});

test('the app\'s own bend follows the box; one a person placed stays', () => {
  const tip = { x: 150, y: 200 };
  const wide = { ...box, height: 90 };
  const own = calloutBend(box, tip);
  assert.deepEqual(bendAfterChange({ box, tip, knee: own }, { box: wide, tip }), { x: 282, y: 345 });
  const placed = { x: 200, y: 330 };
  assert.equal(bendFollowsBox(box, tip, placed), false);
  assert.equal(bendAfterChange({ box, tip, knee: placed }, { box: wide, tip }), placed);
});

const made = (boxAt, tip, fontSize = 12) => {
  const callout = {
    arrowTip: { x: tip.x / W, y: tip.y / H },
    textBoxPosition: { x: boxAt.x / W, y: boxAt.y / H },
    textBoxWidth: 120 / W,
    textBoxHeight: 32 / H,
    style: { fontSize },
  };
  return { ...callout, knee: newCalloutKnee(callout, W, H) };
};

test('the drawn line goes through the bend from every side, and is never led elsewhere', () => {
  for (let x = 20; x < W; x += 17) {
    for (let y = 20; y < H; y += 17) {
      const callout = made(box, { x, y });
      const height = calloutDrawnBoxHeight(32, 12);
      const inside = x >= 300 && x <= 420 && y >= 300 && y <= 300 + height;
      if (inside) continue;
      assert.ok(calloutKneeFollows(callout, W, H), `${x},${y}`);
      const knee = { x: callout.knee.x * W, y: callout.knee.y * H };
      const drawn = calculateCalloutConnection(300, 300, 120, height, knee, { x, y }, 0);
      assert.ok(Math.hypot(drawn.line2Start.x - knee.x, drawn.line2Start.y - knee.y) < 0.01, `bend moved for a tip at ${x},${y}`);
      const leg = { x: Math.abs(drawn.line1Start.x - knee.x), y: Math.abs(drawn.line1Start.y - knee.y) };
      assert.ok(Math.min(leg.x, leg.y) < 0.01, `leg not straight for a tip at ${x},${y}`);
    }
  }
});

test('a box that fits its words takes its bend along; an older Callout keeps its own', () => {
  const measure = () => ({ width: 60, height: 70 });
  const callout = { ...made(box, { x: 150, y: 200 }), text: 'Three lines of words' };
  const fitted = refitCalloutToText(callout, { width: W, height: H }, measure);
  assert.ok(calloutKneeFollows(fitted, W, H));
  const old = { ...callout, knee: { x: 200 / W, y: 230 / H } };
  assert.deepEqual(refitCalloutToText(old, { width: W, height: H }, measure).knee, old.knee);
  assert.equal(calloutKneeAfter(old, { ...old, textBoxHeight: 0.2 }, W, H), old.knee);
});
