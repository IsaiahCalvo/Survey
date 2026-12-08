// #2387: a keyboard-focused PDF form control sits on the page's paper, so
// its ring must read on white: a dark 2px line inside a light band, on every
// kind of control (text, checkbox, radio, dropdown).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/components/PdfjsFormLayer.jsx', import.meta.url), 'utf8');

test("a text field's section ring is two-tone", () => {
  const rule = src.match(/section:has\(> :is\(input:not\(\[type='checkbox'\], \[type='radio'\]\), textarea\):focus-visible\) \{([^}]*)\}/)[1];
  assert.match(rule, /outline: 2px solid var\(--surface-0\);/);
  assert.match(rule, /outline-offset: 2px;/);
  assert.match(rule, /box-shadow: 0 0 0 6px var\(--text-1\);/);
  assert.doesNotMatch(rule, /--text-2/, 'not the light grey alone');
});

test('the checkbox, radio and dropdown ring takes the same two tones', () => {
  const rule = src.match(/\.pdfjsFormLayer section > :is\(input\[type='checkbox'\], input\[type='radio'\], select\):focus-visible \{([^}]*)\}/)[1];
  assert.match(rule, /outline-color: var\(--surface-0\) !important;/);
  assert.match(rule, /box-shadow: 0 0 0 6px var\(--text-1\);/);
});
