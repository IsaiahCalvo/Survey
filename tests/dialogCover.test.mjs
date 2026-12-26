// KAL-1001 (A72): the cover behind a dialog is plain dark with no blur, the
// same in Survey, Walkthru and Plot. It was blurred on fast devices only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const tokens = read('src/styles/tokens.css');

test('one cover per mode, whatever the device', () => {
  assert.match(tokens, /--overlay-scrim: rgba\(10, 10, 11, 0\.72\);/);
  assert.match(tokens, /--overlay-scrim: rgba\(19, 19, 21, 0\.45\);/);
  assert.equal((tokens.match(/--overlay-scrim:/g) || []).length, 3, 'base, suite dark, light');
  assert.doesNotMatch(tokens, /data-backdrop-blur|prefers-reduced-transparency/);
});

test('nothing blurs the page under a dialog', () => {
  const css = read('src/styles.css');
  const rule = css.match(/\*, \*::before, \*::after \{([^}]*)\}/)?.[1] || '';
  assert.match(rule, /(^|\s)backdrop-filter: none !important;/);
  assert.match(rule, /-webkit-backdrop-filter: none !important;/);
});

test('a light dialog lifts on its shadow alone, with no ring round it', () => {
  assert.match(tokens, /--shadow-dialog: 0 24px 60px rgba\(0, 0, 0, 0\.16\);/);
});
