import test from 'node:test';
import assert from 'node:assert/strict';
import { phoneFlyoutTop } from '../src/utils/phoneFlyoutTop.js';

const card = { top: 56, bottom: 328 };
const host = { top: 208, bottom: 260 };

test('a pop-up that fits stands under the View card', () => {
  assert.equal(phoneFlyoutTop({ host, card, height: 190, ceiling: 44, floor: 747 }), 336);
});
test('with no room under the card it stands above its button, clear of the top bar', () => {
  assert.equal(phoneFlyoutTop({ host, card, height: 140, ceiling: 44, floor: 460 }), 60);
});
test('with room in neither place it stays between the top bar and the dock', () => {
  assert.equal(phoneFlyoutTop({ host, card, height: 190, ceiling: 44, floor: 460 }), 262);
  assert.equal(phoneFlyoutTop({ host, card, height: 600, ceiling: 44, floor: 460 }), 52);
});
