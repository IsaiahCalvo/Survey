// #2275: phone chip rows fade only while there is more to scroll that way,
// recomputed on scroll, resize and content change; a finger press on a list
// row or its row menu shows at once ([data-press]).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { edgeFadeState } from '../src/hooks/useEdgeFade.js';

const css = readFileSync(new URL('../src/home/hub.css', import.meta.url), 'utf8');
const block = css.slice(css.indexOf('/* #2275:'));
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('edge fade: only toward the side with more to scroll; none when it fits', () => {
  const row = (scrollLeft, scrollWidth, clientWidth = 368) => edgeFadeState({ scrollLeft, scrollWidth, clientWidth });
  assert.deepEqual(row(0, 872), { start: false, end: true });
  assert.deepEqual(row(200, 872), { start: true, end: true });
  assert.deepEqual(row(504, 872), { start: true, end: false });
  // Scrolled to the end, then the row is made to fit: no fade left over.
  assert.deepEqual(row(504, 368), { start: false, end: false });
  assert.deepEqual(row(0, 368), { start: false, end: false });
});

test('the hook listens to scroll, resize and content change', () => {
  const hook = read('../src/hooks/useEdgeFade.js');
  assert.match(hook, /addEventListener\('scroll', update/);
  assert.match(hook, /new ResizeObserver\(update\)/);
  assert.match(hook, /new MutationObserver\(update\)/);
  // KAL-926: Home's view chips left the phone (its Show menu holds them).
  for (const file of ['../src/home/SheetRegisterBits.jsx', '../src/home/DocumentReviewBits.jsx']) {
    assert.match(read(file), /useEdgeFade\(rowRef/);
  }
});

test('fades key off the marks; rows and row menus answer a finger press', () => {
  assert.match(block, /\[data-edge-fade\]\[data-fade-start\]\[data-fade-end\] \{/);
  assert.match(block, /\.mobile-doc-card\[data-press\],\s*\.survey-hub \.mobile-project-card\[data-press\] \{\s*background: var\(--pressed\);\s*transition: none;/);
  assert.match(block, /\.projects-mobile-folder-row\.drill\[data-press\],\s*\.survey-hub \.projects-mobile-file-row\[data-press\] \{\s*background: var\(--pressed\);\s*transition: none;/);
  assert.match(block, /\.mobile-doc-card,\s*\.survey-hub \.mobile-project-card \{\s*transition: background-color var\(--motion-state\) var\(--ease-out\);/);
  assert.match(block, /\.projects-mobile-folder-row\.drill,\s*\.survey-hub \.projects-mobile-file-row \{\s*transition: background-color var\(--motion-state\) var\(--ease-out\);/);
  assert.match(block, /\[data-glyph-only\]:not\(:disabled\)\[data-press\] > \* \{\s*transform: scale\(0\.88\);/);
  assert.doesNotMatch(block, /animation-timeline/);
});
