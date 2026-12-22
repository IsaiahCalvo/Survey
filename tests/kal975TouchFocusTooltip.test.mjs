import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isTouchFocus } from '../src/utils/quietFocus.js';

test('focus that moves after a tap or Return on a phone shows no tooltip', () => {
  assert.equal(isTouchFocus('touch', 'Enter'), true);
  assert.equal(isTouchFocus('touch', null), true);
});
test('Tab still shows it, with a tablet keyboard or a mouse', () => {
  assert.equal(isTouchFocus('touch', 'Tab'), false);
  assert.equal(isTouchFocus('mouse', 'Enter'), false);
});
test('the shared tooltip asks', () => {
  const src = readFileSync(new URL('../src/components/Tooltip.jsx', import.meta.url), 'utf8');
  assert.match(src, /if \(isFocus && isTouchFocus\(\)\) return;/);
});
