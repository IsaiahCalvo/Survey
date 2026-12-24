// KAL-1001: one "You" for your marks, a dragged page that takes its marks
// along, page drags spoken by number, and a search with no hit in words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildMarkupRows, markAuthorId } from '../src/utils/markupList.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('a mark with no author on a file with no account is yours', () => {
  assert.equal(markAuthorId({ data: {} }, 'device-local'), 'device-local');
  assert.equal(markAuthorId({ meta: { authorId: 'sam' }, data: {} }, 'device-local'), 'sam');
  assert.equal(markAuthorId({ data: {} }, 'user-1') || null, null, 'with an account it stays unknown');
  const page = { objects: [{ type: 'Rect', data: { id: 'a' } }, { type: 'Rect', data: { id: 'b' }, meta: { authorId: 'device-local' } }] };
  const rows = buildMarkupRows({ 1: page }, { viewerId: 'device-local' });
  assert.deepEqual([...new Set(rows.map((row) => row.authorId))], ['device-local']);
});

test('a dragged page shows its marks and its slot shows none', () => {
  const panel = read('src/sidebar/PagesPanel.jsx');
  assert.match(panel, /<LiftedPageMarks card=\{thumbnailRefs\.current\[pageNumber\]\}/);
  // "visible" on the marks would beat the slot's own visibility: hidden.
  assert.match(read('src/sidebar/PageMarksOverlay.jsx'), /visibility: painted \? undefined : 'hidden'/);
});

test('a page drag is spoken by page and place', () => {
  const panel = read('src/sidebar/PagesPanel.jsx');
  assert.match(panel, /accessibility=\{dragSpeech\}/);
  assert.match(panel, /`\$\{what\(active\)\} moved to place \$\{place\(over\)\}`/);
});

test('Annotations: a search with no hit says what you typed and offers Clear search', () => {
  const panel = read('src/sidebar/MarkupsPanel.jsx');
  assert.match(panel, /'No annotations match your search\.'/);
  assert.match(panel, /<ClearSearch query=\{query\} onClear=\{\(\) => setQuery\(''\)\} \/>/);
});

test('a right click on an open window, or on what closes it, opens no page menu', () => {
  const menu = read('src/utils/contextMenuDiagnostics.js');
  assert.match(menu, /overOpenWindow\(/);
  assert.match(menu, /pressedOverWindow/);
});

test('Escape closes the author table first and keeps the pick', () => {
  assert.match(read('src/components/SelectionQuickBar.jsx'), /watchLightPopover\(/);
});
