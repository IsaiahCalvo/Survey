// #2308: the project tabs (Files, Walkthru, Issues, Tasks...) snapped on
// hover (transition: all 0s) and had no pressed step. They follow the suite
// states now: a 150 ms ease-out hover on ground-hover, an instant press on
// ground-pressed that never matches hover, and the finger press mark.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/projectItems/projectItems.css', import.meta.url), 'utf8');

test('the tabs ease colour and fill on the state time', () => {
  assert.match(css, /\.project-items-tabs button \{[^}]*transition: color var\(--motion-state\) var\(--ease-out\), background-color var\(--motion-state\) var\(--ease-out\);/);
});

test('hover tints an idle tab with ground-hover, on a mouse only, and not while pressed', () => {
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\) \{\s*\.project-items-tabs button:not\(\.is-on\):hover:not\(:is\(:active, \[data-press\]\)\) \{[^}]*background-color: var\(--hover-ground\);/);
});

test('a press shows at once on ground-pressed, for a mouse and a finger', () => {
  const rule = css.match(/\.project-items-tabs button:is\(:active, \[data-press\]\) \{([^}]*)\}/);
  assert.ok(rule, 'press rule');
  assert.match(rule[1], /background-color: var\(--pressed-ground\);/);
  assert.match(rule[1], /transition: none;/);
});

test('Tab reaches a tab with the 2px focus ring', () => {
  assert.match(css, /\.project-items-tabs button:focus-visible \{\s*outline: 2px solid var\(--focus\);/);
});
