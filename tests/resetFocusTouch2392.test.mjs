// Survey #2392: the reset page's fields show keyboard focus on their box,
// and on a touch screen its buttons and fields are 44px tall.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../src/components/ResetPasswordPage.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/components/ResetPasswordPage.css', import.meta.url), 'utf8');

test('the page loads its own stylesheet and no field turns its outline off inline', () => {
  assert.match(page, /import '\.\/ResetPasswordPage\.css';/);
  assert.doesNotMatch(page, /outline: 'none'/);
});

test('keyboard focus puts a 2px focus edge on the field box, never on a click', () => {
  assert.match(css, /html\[data-focus-ring='keyboard'\] \[data-reset-password-page\] input:focus-visible \{[^}]*border-color: var\(--focus\) !important;[^}]*box-shadow: 0 0 0 1px var\(--focus\);/);
});

test('touch screens get 44px buttons and fields', () => {
  const touch = css.slice(css.indexOf('@media (pointer: coarse)'));
  assert.match(touch, /\[data-reset-password-page\] \.hub-btn \{[^}]*min-height: 44px;/);
  assert.match(touch, /\[data-reset-password-page\] input \{[^}]*min-height: 44px;[^}]*font-size: 16px !important;/);
});

test('the requirements (i) is 44px to a finger, and a touch screen skips autoFocus', () => {
  const touch = css.slice(css.indexOf('@media (pointer: coarse)'));
  assert.match(touch, /\[aria-label='Password requirements'\]::after \{[^}]*inset: -14px;/);
  assert.match(page, /autoFocus=\{!touchScreen\(\)\}/);
  assert.match(page, /matchMedia\?\.\('\(pointer: coarse\)'\)/);
});
