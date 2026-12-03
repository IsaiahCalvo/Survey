/**
 * KAL-863 desktop sweep (owner: nothing in the app may jump or shove; every
 * layout change animates). Each test below pins one jump that was measured
 * frame by frame in a production build at 1024-1920 wide, Nightly flags on.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

// Body of a `const name = useCallback(() => { ... }, [...])` in a source file.
function callbackBody(source, name) {
  const start = source.indexOf(`const ${name} = useCallback(`);
  assert.ok(start >= 0, `${name} found`);
  const end = source.indexOf('}, [', start);
  assert.ok(end > start, `${name} ends`);
  return source.slice(start, end);
}

test('closing a left panel: the scroll clamp waits for the side room to reach the DOM', () => {
  // Measured: closing Search at 1440 drew the page 110 px to the RIGHT for one
  // frame (388 -> 498 -> 314) before it glided left. The scroll handler's
  // syncSideRoom set the new (smaller) room in the ref, and recomputeWindow's
  // clamp then cut scrollLeft to that room's max while the content still had
  // the old room laid out.
  const src = read('../src/components/PdfjsViewerContainer.jsx');
  const body = callbackBody(src, 'clampHorizontalScroll');
  const guard = body.indexOf('if (appliedSideRoomRef.current !== sideRoomRef.current) return;');
  assert.ok(guard > 0, 'the clamp skips a pending side room change');
  assert.ok(guard < body.indexOf('el.scrollLeft = nextLeft'), 'before any scroll write');
  // The room's own layout effect still moves scrollLeft with the room, and
  // marks the room as applied, so the clamp runs again on the next pass.
  assert.match(src, /appliedSideRoomRef\.current = sideRoom;\s*const snapshot = sideScrollSnapshotRef\.current;/);
  assert.match(src, /el\.scrollLeft = compensateScrollLeftForSideRoom\(base, previous\.left, sideRoom\.left\);/);
});

test('a tab\'s unsaved dot fades in its own 12px slot; the name never moves', () => {
  // Measured: every edit pulled the tab's name 7px left (a bare 5px dot
  // replaced the 12px spacer) and ~90 ms later back when it saved.
  const src = read('../src/TabBar.jsx');
  const start = src.indexOf('The unsaved dot sits in the same 12px slot');
  assert.ok(start > 0, 'one slot for both states');
  const block = src.slice(start, src.indexOf('{tab.name}', start));
  assert.match(block, /width: '12px',\s*marginRight: '7px',\s*flexShrink: 0,/);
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
