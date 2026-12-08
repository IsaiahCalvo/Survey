// #2355: the Home left rail items and the account button snapped on hover
// (transition 0s) while Upload and New beside them fade over 150ms. Checked in
// Chromium: both now fade in over --motion-state and the press lands at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../src/home/hub.css', import.meta.url), 'utf8');

test('rail items and the account button fade between rest and hover', () => {
  assert.match(css,
    /\.survey-hub \.nav button,\s*\.survey-hub \.who > button \{\s*transition: background-color var\(--motion-state\) var\(--ease-out\),\s*color var\(--motion-state\) var\(--ease-out\);\s*\}/);
});

test('the press lands at once', () => {
  assert.match(css, /\.survey-hub \.nav button:active,\s*\.survey-hub \.who > button:active \{\s*transition: none;\s*\}/);
});
