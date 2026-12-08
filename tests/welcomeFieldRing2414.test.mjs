// #2414: Email and Password on the Welcome card show the 2px grey ring when
// reached with Tab. Typing fields never take an outline (styles.css), so the
// ring is a box shadow, shown only while the keyboard moves focus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/components/AuthModal.css', import.meta.url), 'utf8');

test('Welcome card fields draw the focus ring on keyboard focus only', () => {
  const rule = css.match(/html\[data-focus-ring='keyboard'\] \.auth-form-group input:focus-visible \{[^}]*\}/);
  assert.ok(rule, 'keyboard-only focus rule for the card fields');
  assert.match(rule[0], /box-shadow: 0 0 0 2px var\(--focus\);/);
});

test('a click into a field keeps the quiet border', () => {
  assert.match(css, /\.auth-form-group input:focus \{\s*outline: none;\s*border-color: var\(--text-3\);[^}]*box-shadow: none;/);
});
