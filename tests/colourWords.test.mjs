import test from 'node:test';
import assert from 'node:assert/strict';
import { colourLabel, colourWords } from '../src/utils/quickStylePresets.js';

test('a colour is named in plain words, light and dark', () => {
  const want = { '#FF0000': 'red', '#0000ff': 'blue', '#f97316': 'orange', '#22c55e': 'green', '#a855f7': 'purple', '#F472B6': 'light pink', '#878E97': 'gray', '#7a3b0a': 'brown', '#123': 'dark blue', '#010203': 'black' };
  for (const [hex, words] of Object.entries(want)) assert.equal(colourWords(hex), words, hex);
});

test('a label keeps the code, so two near colours never share one', () => {
  assert.equal(colourLabel('#22c55e'), 'Green, #22c55e');
  assert.equal(colourLabel('transparent'), 'transparent');
  assert.equal(colourLabel(null), '');
});
