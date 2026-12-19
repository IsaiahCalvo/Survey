// #2415: on the phone viewer the "Document locked." banner starts right of
// the tool rail, as on desktop. At left 0 the rail hid its first letters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

test('phone viewer lock banner starts at the rail edge', () => {
  const rule = css.match(/html\.survey-viewer-open \.document-lock-banner \{[^}]*\}/);
  assert.ok(rule, 'phone viewer rule for .document-lock-banner');
  assert.match(rule[0], /left: var\(--mobile-rail-w, 36px\) !important;/);
  assert.doesNotMatch(rule[0], /left: 0 !important;/);
});
