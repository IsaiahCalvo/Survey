import test from 'node:test';
import assert from 'node:assert/strict';
import { pressClosesCard } from '../src/hooks/useCloseCardOnPressOutside.js';

const STAMP = { cardSelector: '[data-stamp-picker]', toggleLabel: 'Stamp' };
// A pressed thing, told by the selectors it (or a parent) answers to.
const pressed = (inside = [], label = null) => ({
  closest: (selector) => {
    if (selector === 'button') return label == null ? null : { getAttribute: () => label };
    return selector.split(',').some((one) => inside.includes(one.trim())) ? {} : null;
  },
});

test('a press on the rail or the page closes the card, so it never covers the menu that opens', () => {
  assert.equal(pressClosesCard(pressed([], 'Share or export'), STAMP), true);
  assert.equal(pressClosesCard(pressed(), STAMP), true);
});

test('a press in the card, in a window over it, or on its own tool button is not an outside press', () => {
  assert.equal(pressClosesCard(pressed(['[data-stamp-picker]'], 'APPROVED'), STAMP), false);
  assert.equal(pressClosesCard(pressed(['[role="dialog"]'], 'Save'), STAMP), false);
  assert.equal(pressClosesCard(pressed([], 'Stamp'), STAMP), false);
});
