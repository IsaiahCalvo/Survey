import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolvePinchCommitCursor,
  resolvePinchEndTransition,
} from '../mobilePinchGesture.js';

test('pinch commit follows the latest two-finger centroid', () => {
  assert.deepEqual(resolvePinchCommitCursor({
    originCursorX: 80,
    originCursorY: 120,
    currentCursorX: 143,
    currentCursorY: 211,
  }), { x: 143, y: 211 });
});

test('a finger lifting mid-pinch keeps the pinch going with the fingers left (iOS)', () => {
  assert.deepEqual(resolvePinchEndTransition('pinch', 1), {
    commit: false,
    rebase: true,
    glide: false,
    nextMode: 'pinch',
  });
});

test('the last finger lifting commits once and may glide on', () => {
  assert.deepEqual(resolvePinchEndTransition('pinch', 0), {
    commit: true,
    rebase: false,
    glide: true,
    nextMode: null,
  });
});

test('an older pinch-release wind-down still ends without a second commit', () => {
  assert.deepEqual(resolvePinchEndTransition('pinch-release', 0), {
    commit: false,
    rebase: false,
    glide: false,
    nextMode: null,
  });
});
