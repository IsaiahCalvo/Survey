import assert from 'node:assert/strict';
import test from 'node:test';
import { toastShift } from '../src/utils/toastShift.js';

test('a notice stays in the middle where it covers no side panel', () => {
  assert.equal(toastShift({ width: 420, window: 1440, left: 368, right: 48 }), 0);
  assert.equal(toastShift({ width: 420, window: 1440 }), 0);
});

test('it moves beside an open panel, by no more than it must', () => {
  assert.equal(toastShift({ width: 420, window: 920, left: 368, right: 48 }), 130);
  assert.equal(toastShift({ width: 420, window: 920, left: 48, right: 340 }), -102);
});

test('with less room than it needs, it stands in the middle of what is left', () => {
  assert.equal(toastShift({ width: 420, window: 920, left: 368, right: 340 }), 14);
});
