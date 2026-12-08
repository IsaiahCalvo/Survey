// #2406: the tool row's setting pills kept the raised fill under the mouse.
// #2320: the pen type tiles used a one-off grey that snapped on.
// #2405: on a phone the No scale chip sat under the sheet pill.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('the suite pill hover outweighs the old-look hover and fades on the state time', () => {
  const css = read('../src/styles.css');
  assert.ok(css.includes("html[data-look='suite'] .chrome-pill:hover:not(:disabled):not([aria-disabled='true']):not(:active) { background: var(--surface-3); }"));
  const base = css.slice(css.indexOf('.chrome-pill {\n'), css.indexOf('}', css.indexOf('.chrome-pill {\n')));
  assert.match(base, /transition: background-color var\(--motion-state\) var\(--ease-out\)/);
});

test('pen type tiles use the one hover and press fills, with no one-off grey', () => {
  const css = read('../src/components/PenTypePicker.css');
  assert.ok(!css.includes('rgba(127, 127, 127, 0.12)'));
  assert.match(css, /\.pen-types__tile:hover:not\(:is\(:active, \[data-press\]\)\) \{ background-color: var\(--hover\); \}/);
  assert.match(css, /\.pen-types__tile:is\(:active, \[data-press\]\) \{\s*background-color: var\(--pressed\);\s*transition: none;/);
});

test('on a phone the No scale chip stands above the sheet pill', () => {
  const css = read('../src/styles/marksHidden.css');
  assert.match(css, /body:has\(\.sheet-set-bar\.is-phone\) \.measure-no-scale-chip \{\s*bottom: calc\(var\(--mobile-dock-bar-height, 46px\) \+ 68px\);/);
  assert.match(css, /body:has\(\.pinned-dock-shell\.is-phone\):has\(\.sheet-set-bar\.is-phone\) \.measure-no-scale-chip \{\s*bottom: calc\(var\(--mobile-dock-bar-height, 46px\) \+ 124px\);/);
});
