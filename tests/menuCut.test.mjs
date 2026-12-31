import test from 'node:test';
import assert from 'node:assert/strict';
import { menuCutHeight } from '../src/utils/menuCut.js';

const menu = (rows, each, scrollHeight = rows * each) => ({
  scrollHeight,
  clientHeight: scrollHeight,
  querySelectorAll: () => Array.from({ length: rows }, (_, i) => ({ offsetTop: i * each, offsetHeight: each })),
});

test('a menu that fits keeps its height', () => {
  assert.equal(menuCutHeight(menu(5, 44), 400), null);
});

test('a menu too tall for the screen ends in the middle of a row', () => {
  // Fourteen rows of 44 in room for exactly ten: the edge would land between two rows.
  assert.equal(menuCutHeight(menu(14, 44), 440), 9 * 44 + 22);
  // Room for ten and three quarters: the eleventh shows its top half.
  assert.equal(menuCutHeight(menu(14, 44), 473), 10 * 44 + 22);
});
