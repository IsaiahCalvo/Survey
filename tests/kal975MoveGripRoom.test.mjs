import test from 'node:test';
import assert from 'node:assert/strict';
import { MOVE_GRIP_SPOTS, pickMoveGripSpot } from '../src/utils/moveGripRoom.js';

// A pick 100 px tall with its middle at (200, 300): spots 36 px off its edges.
const points = MOVE_GRIP_SPOTS.map(({ above, side }) => ({ x: 200 + side, y: above ? 214 : 386 }));
const below = { x: 200, y: 386 };
const above = { x: 200, y: 214 };

test('in the open the Move grip stays above the pick, opposite rotate', () => {
  assert.equal(pickMoveGripSpot({ points, rotate: below, spotFree: () => true }), 0);
});
test('rotate flipped above (the foot bars cover below): the grip stands beside it', () => {
  const spot = pickMoveGripSpot({ points, rotate: above, spotFree: (x, y) => y < 350 });
  assert.deepEqual(MOVE_GRIP_SPOTS[spot], { above: true, side: 44 });
});
test('a bar over the spot above sends the grip below, beside rotate', () => {
  const spot = pickMoveGripSpot({ points, rotate: below, spotFree: (x, y) => y > 240 });
  assert.deepEqual(MOVE_GRIP_SPOTS[spot], { above: false, side: 44 });
});
test('no spot in sight: still never on the rotate grabber', () => {
  assert.equal(pickMoveGripSpot({ points, rotate: above, spotFree: () => false }), 1);
  assert.equal(pickMoveGripSpot({ points, rotate: null, spotFree: () => false }), 0);
});
