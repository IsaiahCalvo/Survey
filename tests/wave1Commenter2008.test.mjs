// PR 2008 recheck: a Commenter opens Insert (or Text) for Page comment, the
// first paint wears the suite ground, and cancelling Wall area on the phone
// keeps the Measure strip open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('a Commenter\'s desktop tool bar stays live; tools they cannot use dim on their own', () => {
  const shell = read('src/AppShell.jsx');
  assert.match(shell, /data-tool-toolbar="true"[\s\S]{0,300}data-can-comment=\{toolsViewOnly && !textViewOnly \? 'true' : undefined\}/);
  assert.match(shell, /if \(!toolsViewOnly && !REVIEW_TOOL_IDS\.includes\(bottomToolbarApi\.activeTool\)\) \{/);
  const css = read('src/components/collab/ReadOnlyGate.css');
  assert.match(css, /body\[data-readonly="true"\] \[data-tool-toolbar="true"\]\[data-can-comment="true"\] \{\s*opacity: 1;\s*pointer-events: auto;/);
  assert.match(css, /\[data-can-comment="true"\] \[aria-disabled="true"\] \{\s*opacity: 0\.5;\s*pointer-events: none;/);
  // The lift comes after the gate, so it wins on the same element.
  assert.ok(css.indexOf('[data-can-comment="true"] {') > css.indexOf('body[data-readonly="true"] [data-tool-toolbar="true"],'));
});

test('a Commenter\'s phone rail keeps the group that holds Page comment live', () => {
  const chrome = read('src/mobile/MobilePdfViewerChrome.jsx');
  assert.match(chrome, /const commenterOnly = bottomToolbarApi\?\.canDraw === false && bottomToolbarApi\?\.canWriteComments === true;/);
  assert.match(chrome, /data-readonly-disabled=\{commenterOnly && group\.tools\?\.some\(\(t\) => t\.id === 'pin'\) \? undefined : 'true'\}/);
});

test('the first paint wears the suite ground, not the old one', () => {
  const html = read('index.html');
  assert.match(html, /<meta name="theme-color" content="#131315" \/>/);
  assert.match(html, /background: #131315;/);
  assert.doesNotMatch(html, /#0d0f14/);
});

test('cancelling Wall area on the phone holds the Measure strip it came from', () => {
  const viewer = read('src/PDFViewer.jsx');
  const at = viewer.indexOf('const cancelFrom = (activeCategoryDropdown) => {');
  assert.ok(at > 0);
  const body = viewer.slice(at, at + 700);
  assert.match(body, /if \(next\.holdRow && !openNow\) setActiveCategoryDropdown\(next\.holdRow\);/);
  assert.match(body, /cancelFrom\(openNow \|\| \(mobileMode && suiteMatchOn \? 'measure' : null\)\);/);
});

test('a phone View flyout stops above the bottom dock', () => {
  const fly = read('src/components/RailFlyout.jsx');
  assert.match(fly, /document\.querySelector\('\.mobile-pdf-dock'\)\?\.getBoundingClientRect\(\)/);
  // KAL-975: where it stands is phoneFlyoutTop (kal975PhoneFlyoutTop.test.mjs).
  assert.match(fly, /phoneFlyoutTop\(\{ host: hostRect, card: railRect, height, gap, ceiling, floor \}\)/);
  assert.match(fly, /card\.style\.overflowY = card\.scrollHeight > room \? 'auto' : '';/);
});

test('the phone View card wraps its view buttons into rows of three', () => {
  const css = read('src/components/ViewStripMenu.css');
  assert.match(css, /\.view-drawer\[data-phone='true'\] \.view-drawer__toggles \{\s*grid-auto-flow: row;\s*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);\s*\}/);
});
