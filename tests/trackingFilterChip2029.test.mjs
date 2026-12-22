import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/components/surveyMarkerTracking.css', import.meta.url), 'utf8');
const rule = (selector) => css.split(`${selector} {`)[1]?.split('}')[0];

test('#2029: selection changes paint only, and hover applies to unselected chips', () => {
  const selected = rule('.survey-tracking-chip[aria-pressed="true"]');
  assert.match(selected, /background: var\(--surface-3\)/);
  assert.doesNotMatch(selected, /font|width|padding|border|margin|height/);
  assert.ok(rule('.survey-tracking-chip[aria-pressed="false"]:hover:not(:is(:active, [data-press]))'));
  assert.doesNotMatch(css, /\.survey-tracking-chip(?:\[aria-pressed="true"\])?:hover/);
});

test('#2029: a press darkens the chip immediately, then release fades', () => {
  const base = rule('.survey-tracking-chip');
  assert.match(base, /--pressed: color-mix\(in srgb, var\(--panel-well\) 75%, black\)/);
  assert.match(base, /--pressed-2: var\(--pressed\)/);
  assert.match(base, /transition: background-color var\(--motion-state\) var\(--ease-out\)/);
  const pressed = rule('.survey-tracking-chip:is(:active, [data-press])');
  assert.match(pressed, /background-color: var\(--pressed\)/);
  assert.match(pressed, /transition: none/);
});

test('#2029: rail-wide hover and press rules leave the chip states in place', () => {
  const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
  const rail = read('surveyRailPanel.css');
  for (const state of [':active', ':hover:not(:active)']) {
    const selector = rail.split('\n').find((line) => line.includes('.survey-rail__list button') && line.endsWith(`${state} {`));
    assert.match(selector, /:not\(\.survey-marker-entity-option, \.survey-tracking-chip\)/);
  }
  const sharedHover = read('styles/states.css').split('\n').find((line) =>
    line.includes('#chrome-right-host button') && line.includes(':hover:not(:active)'));
  assert.match(sharedHover, /:not\(:where\([^)]*\.survey-tracking-chip\)\)/);
});
