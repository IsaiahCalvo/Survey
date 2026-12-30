// A dialog that gets a message grows in one glide (KAL-1053).
import test from 'node:test';
import assert from 'node:assert/strict';
import { dialogGrows } from '../src/hooks/useDialogGrow.js';

const at = (height, width = 440, windowHeight = 900) => ({ height, width, windowHeight });

test('a message that comes makes the dialog glide', () => {
  assert.equal(dialogGrows(at(269), at(321)), true);
  assert.equal(dialogGrows(at(321), at(269)), true);
});

test('the first size, a hair, and a window that changes size do not', () => {
  assert.equal(dialogGrows(null, at(269)), false);
  assert.equal(dialogGrows(at(269), at(271)), false);
  assert.equal(dialogGrows(at(269), at(321, 380)), false);
  assert.equal(dialogGrows(at(600), at(500, 440, 540)), false);
});
