// Survey #2392: the reset page's fields show keyboard focus on their box,
// and on a touch screen its buttons and fields are 44px tall.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../src/components/ResetPasswordPage.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/components/ResetPasswordPage.css', import.meta.url), 'utf8');
const reqs = readFileSync(new URL('../src/components/PasswordRequirements.jsx', import.meta.url), 'utf8');
const reqsCss = readFileSync(new URL('../src/components/PasswordRequirements.css', import.meta.url), 'utf8');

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

test('the requirements (i) is 44px to a finger on every page, and a touch screen skips autoFocus', () => {
  // The pad lives with the component, so account settings and the
  // finish-account card get it too, not only the reset page.
  assert.match(reqs, /import '\.\/PasswordRequirements\.css';/);
  assert.match(reqs, /className="password-requirements-icon"/);
  const touch = reqsCss.slice(reqsCss.indexOf('@media (pointer: coarse)'));
  assert.match(touch, /\.password-requirements-icon::after \{[^}]*inset: -14px;/);
  assert.doesNotMatch(css, /Password requirements/);
  assert.match(page, /autoFocus=\{!touchScreen\(\)\}/);
  assert.match(page, /matchMedia\?\.\('\(pointer: coarse\), \(hover: none\)'\)/);
});
