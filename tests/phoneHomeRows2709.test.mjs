// Survey issue 2709 and KAL-976 (S24): long names on the phone's Documents
// list, and the sort button's fill.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitFileNameLines, splitFileNameMiddle } from '../src/home/fileNameDisplay.js';

const css = readFileSync(new URL('../src/home/hub.css', import.meta.url), 'utf8');

test('a phone name splits where the middle cut does, with the space left on the first line', () => {
  const siblings = ['Camden E-101 First Floor.pdf', 'Camden E-102 Second Floor.pdf', 'Hall - A01 Cover.pdf'];
  for (const name of [...siblings, 'plan.pdf', '']) {
    const lines = splitFileNameLines(name, siblings);
    assert.equal(lines.head + lines.tail, name);
    assert.equal(lines.tail, splitFileNameMiddle(name, siblings).tail.trimStart());
    assert.doesNotMatch(lines.tail, /^\s/);
  }
});

test('the phone sort button fills its 28px outline, never its 44px tap box', () => {
  assert.match(css, /\.documents-mobile-filter:is\(:hover, :active, \[aria-expanded='true'\]\)\s*\{\s*background-color:\s*transparent !important;/);
  assert.match(css, /\.documents-mobile-filter\[aria-expanded='true'\] \.documents-mobile-filter-visual\s*\{\s*background:\s*var\(--surface-3\);/);
  const states = readFileSync(new URL('../src/styles/states.css', import.meta.url), 'utf8');
  assert.doesNotMatch(states, /\.documents-mobile-filter\b/);
});
