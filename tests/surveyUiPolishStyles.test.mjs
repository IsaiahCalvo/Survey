import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('grey pickers use raised-2 on hover and ValueSelect keeps the selected fill with the glide', () => {
  assert.match(read('components/AnnotationDropdown.jsx'), /role="listbox" aria-label=\{label\}>\s*<MenuGlide \/>/);
  const css = read('components/ValueSelect.css');
  assert.match(css, /\.value-select \.chrome-pill[^{}]*:hover[^{}]*\{\s*background: var\(--surface-3\)/);
  assert.match(css, /\.value-select__menu \.annotation-dropdown__options > button \{[^}]*transition: background-color var\(--motion-state\)/);
  assert.match(css, /\.value-select__menu \.annotation-dropdown__options > button\.is-active:not\(:is\(:active, \[data-press\]\)\) \{\s*background: var\(--surface-3\) !important;/);
  const dropdown = read('components/AnnotationDropdown.css');
  assert.match(dropdown, /button:not\(\.is-active\):hover,[^{]+\{[^}]*background: var\(--hover\)/);
  assert.match(dropdown, /button\.is-active,[^{]+\{[^}]*background: var\(--surface-3\)/);
});

test('review and tracking selection keeps the font weight and review tones use tokens', () => {
  const review = read('home/documentReview.css');
  const tracking = read('components/surveyMarkerTracking.css');
  for (const css of [review, tracking]) {
    const selected = css.match(/-chip\[aria-pressed="true"\]\s*\{([^}]+)\}/)?.[1];
    assert.ok(selected);
    assert.match(selected, /background: var\(--surface-3\)/);
    assert.doesNotMatch(selected, /\bfont(?:-weight|-size)?:/);
  }
  const tones = [...review.matchAll(/--tone:\s*(.*?);/g)].map(([, value]) => value);
  assert.equal(new Set(tones).size, 5);
  assert.ok(tones.every((tone) => /^var\(--[a-z0-9-]+\)$/.test(tone)));
});

test('sheet list cards and their labels keep their height inside the scroll area', () => {
  const css = read('sheets/sheetSet.css');
  assert.match(css, /\.sheet-set-view__scroll\.is-list \.sheet-set-card \{[^}]*flex: none/);
  assert.match(css, /\.sheet-set-card__label \{[^}]*flex: none/);
});
