// KAL-863 jump fixes in PR 2281 (moved out of desktopJumpSweep.test.mjs so
// that file stays as it is on main).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('a tab\'s unsaved dot fades in its own 12px slot; the name never moves', () => {
  // Measured: every edit pulled the tab's name 7px left (a bare 5px dot
  // replaced the 12px spacer) and ~90 ms later back when it saved.
  const src = read('../src/TabBar.jsx');
  const start = src.indexOf('The unsaved dot sits beside the close button');
  assert.ok(start > 0, 'one slot for both states');
  const block = src.slice(start, src.indexOf('hasPendingDualWrite && (', start));
  assert.match(block, /width: '12px',\s*marginLeft: '4px',\s*flexShrink: 0,/);
  assert.match(block, /opacity: tab\.hasUnsavedAnnotations \? 1 : 0,/);
  assert.match(block, /transition: 'opacity var\(--motion-state, 150ms\) var\(--ease-out, ease-out\)'/);
  // Saved: no "Unsaved changes" image for assistive tech or the E2E check.
  assert.match(block, /tab\.hasUnsavedAnnotations \? \{\s*role: 'img',\s*'aria-label': 'Unsaved changes \(Cmd\/Ctrl\+S to save\)'/);
  assert.match(block, /: \{ 'aria-hidden': 'true' \}\)/);
  assert.doesNotMatch(src, /\) : tab\.hasUnsavedAnnotations \? \(/, 'no separate dot branch');
});

test('Pages panel: a page\'s box has its own shape before its picture lands', () => {
  // Measured: on a landscape sheet the first open drew the page box as a
  // letter page (155 x 200), then 200 x 129 when the thumbnail arrived
  // ~800 ms later, moving every card below it up 71 px.
  const src = read('../src/sidebar/PagesPanel.jsx');
  const start = src.indexOf('// Generate aspect ratios for all pages');
  assert.ok(start > 0);
  const block = src.slice(start, src.indexOf('}, [pdfDoc, numPages, getThumbnail]);', start));
  assert.match(block, /if \(!pdfDoc\) return undefined;/);
  assert.doesNotMatch(block, /typeof getThumbnail === 'function'\) return/, 'no longer skipped with a thumbnail provider');
  // With a provider, a shape its picture already brought wins.
  assert.match(block, /if \(provider\) setPageAspectRatios\(\(prev\) => \(\{ \.\.\.ratios, \.\.\.prev \}\)\);/);
  // A document swapped mid-read drops the old answer.
  assert.match(block, /if \(!live\) return;/);
  assert.match(block, /return \(\) => \{ live = false; \};/);
});

test('Home: the first visit to Library or Archive keeps the current tab until its code is in', () => {
  // Measured: the first click on Library showed "Templates . Loading
  // templates..." and on Archive "Documents . Loading documents..." for
  // ~300 ms, because each lazy tab mounted its own Suspense boundary with the
  // tab change, and a new boundary shows its fallback even in a transition.
  const src = read('../src/home/SurveyHub.jsx');
  assert.match(src, /startTransition\(\(\) => setTab\(nextTab\)\);/);
  const open = src.indexOf("<Suspense fallback={<HubLoading {...common} tab={tab === 'library' ? 'templates' : 'documents'} />}>");
  assert.ok(open > 0, 'one shared boundary');
  const close = src.indexOf('</Suspense>', open);
  const inside = src.slice(open, close);
  assert.match(inside, /\{tab === 'library' && \(\s*<LibraryScreen /);
  assert.match(inside, /\{tab === 'archive' && \(\s*<ArchiveScreenContainer /);
  assert.doesNotMatch(inside.slice(1), /<Suspense/, 'no inner boundary mounted by the change');
  // The boundary itself is not behind a tab condition.
  const before = src.slice(Math.max(0, open - 200), open);
  assert.doesNotMatch(before, /tab === '(library|archive)' && \(\s*$/);
});
