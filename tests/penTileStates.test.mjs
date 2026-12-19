// #2320: the pen type tiles follow the suite states (SUITE-RULES "One look for
// every control"): hover glides on the state time in Survey's hover colour, a
// press shows at once in the pressed colour, and no one-off grey is left.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/components/PenTypePicker.css', import.meta.url), 'utf8');

test('the pen tiles hover on the state time, in the hover colour', () => {
  assert.match(css, /\.pen-types__tile \{\s*transition: background-color var\(--motion-state, 150ms\) var\(--ease-out,/);
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\) \{\s*\.pen-types__tile:hover:not\(:is\(:active, \[data-press\]\)\) \{ background-color: var\(--hover\); \}/);
  assert.doesNotMatch(css, /127, 127, 127/);
});

test('a press shows at once and never matches hover; Tab shows the ring', () => {
  assert.match(css, /\.pen-types__tile:is\(:active, \[data-press\]\) \{\s*background-color: var\(--pressed\);\s*transition: none;/);
  assert.match(css, /\.pen-types__tile:focus-visible \{\s*outline: 2px solid var\(--focus\);/);
});
