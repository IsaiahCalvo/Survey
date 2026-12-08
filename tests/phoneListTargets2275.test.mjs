// #2275: on the phone lists the row menu's press area is 44 tall, and a chip
// row wider than the screen fades at the edge it can scroll toward.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/home/hub.css', import.meta.url), 'utf8');
const block = css.slice(css.indexOf('/* #2275:'));

test('the phone row menu gets an invisible 44px-tall zone', () => {
  assert.ok(block.length > 0);
  assert.match(block, /:is\(\.mobile-doc-card, \.projects-mobile-folder-row, \.projects-mobile-file-row\) \.hub-icon-btn\[aria-haspopup='menu'\]::after \{\s*content: '';\s*position: absolute;\s*top: calc\(50% - 22px\);\s*bottom: calc\(50% - 22px\);/);
});

test('the Home chip rows fade only while there is more to scroll', () => {
  assert.match(block, /@supports \(animation-timeline: scroll\(\)\) \{\s*\.survey-hub \.home-filter-chips,\s*\.doc-review-chips--phone \{[^}]*animation: hub-tabs-fade linear both;\s*animation-timeline: scroll\(self inline\);/);
  assert.match(css, /@keyframes hub-tabs-fade/);
});
