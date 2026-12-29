// KAL-1044: a page whose marks could not be read looked like a page with none.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { marksNotLoadedWords } from '../src/utils/marksNotLoadedWords.js';
import { getSyncStatusViewModel } from '../src/utils/syncStatusViewModel.js';

test('the page says the marks did not load, and whether trying again can help', () => {
  assert.match(marksNotLoadedWords(new Error('Failed to fetch')).text, /^The marks on this document didn’t load\. \S/);
  assert.equal(marksNotLoadedWords({ code: '42501', message: 'permission denied for table x' }).text, 'You don’t have access to the marks on this document.');
  assert.deepEqual(marksNotLoadedWords({ code: 'ANNOTATION_DOCUMENT_DELETED' }), { text: 'This document was deleted.', canRetry: false });
  for (const err of [null, { code: '57014', message: 'canceling statement due to statement timeout' }]) {
    assert.doesNotMatch(marksNotLoadedWords(err).text, /57014|statement|undefined|null/);
  }
});

test('the words leave "Try again" to the button, and stand clear of the phone rail', () => {
  assert.equal(marksNotLoadedWords(null).text, 'The marks on this document didn’t load.');
  const css = readFileSync(new URL('../src/styles/marksHidden.css', import.meta.url), 'utf8');
  assert.match(css, /\.marks-hidden-chip\[data-marks-not-loaded\] \{\s*left: calc\(50% \+ var\(--mobile-rail-w, 36px\) \/ 2\);\s*max-width: calc\(100vw - var\(--mobile-rail-w, 36px\) - 16px\);/);
});

test('the dot says the marks are not loaded, never that a change was undone', () => {
  const view = getSyncStatusViewModel({ marksNotLoaded: true, healthy: false, stage: 'error' });
  assert.equal(view.label, 'Not loaded');
  assert.match(view.detail, /Nothing is lost/);
});

test('messages stand above the notice at the foot of the page', () => {
  const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
  assert.match(read('components/ToastHost.jsx'), /'\.marks-hidden-chip', '\.measure-no-scale-chip'/);
  assert.match(read('components/collab/UndoToast.css'), /\[data-page-foot-chip\] \.undo-toast/);
});
