// #2387: a keyboard-focused PDF form control sits on the page's paper, so
// its ring must read on white: a dark 2px line inside a light band, on every
// kind of control (text, checkbox, radio, dropdown).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/components/PdfjsFormLayer.jsx', import.meta.url), 'utf8');

test('the ring on every field\'s section is two-tone', () => {
  const rule = src.match(/section:has\(> :is\(input, textarea, select\):focus-visible\) \{([^}]*)\}/)[1];
  assert.match(rule, /outline: 2px solid #131315;/);
  assert.match(rule, /outline-offset: 0;/);
  assert.match(rule, /box-shadow: 0 0 0 4px #fff;/);
  // Paper is white in light and dark: the app's own colours swap over and one of the two tones is lost.
  assert.doesNotMatch(rule, /var\(--/, 'no colour of the app');
});

// KAL-975: a ring on the control itself is scaled by the zoom, so it thinned to
// nothing when zoomed out. The section is not scaled.
test('the checkbox, radio and dropdown draw no ring of their own', () => {
  const rule = src.match(/\.pdfjsFormLayer section > :is\(input\[type='checkbox'\], input\[type='radio'\], select\):focus-visible \{([^}]*)\}/)[1];
  assert.match(rule, /outline: none !important;/);
  assert.match(rule, /box-shadow: none !important;/);
});

// KAL-975: with the app's dark color-scheme the browser drew an unpicked radio
// as a dark filled circle, which reads as picked. The page is always paper.
test('form controls are drawn for white paper in dark mode', () => {
  assert.match(src.match(/\.pdfjsFormLayer \{([^}]*)\}/)[1], /color-scheme: light;/);
});
