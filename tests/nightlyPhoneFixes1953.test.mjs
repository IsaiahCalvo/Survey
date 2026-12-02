// Codex hunt (Survey Nightly flags), Dec 2: four findings fixed together.
// #1953 the View drawer closed on a press in the portalled grid-unit list, so
//       with Reduce motion the unit never saved.
// #1954 on a phone the sheet bar stood over the "marks hidden" chip and took
//       the tap on Show.
// #1955 on a phone the Comments sheet stayed over the page after + Page
//       comment, so the next tap could not place the pin.
// #1956 on a phone a Viewer / Commenter could arm Callout and other draw
//       tools from the rail; the server refuses the write.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('#1953: a press in the portalled value list keeps the View drawer open', () => {
  const src = read('../src/components/ViewStripMenu.jsx');
  const handler = src.slice(src.indexOf('const onPointerDown'), src.indexOf('const onKeyDown'));
  assert.match(handler, /event\.target\?\.closest\?\.\('\.value-select__menu'\)\) return;/);
  assert.ok(handler.indexOf('.value-select__menu') < handler.indexOf('close();'), 'checked before closing');
  // The list it guards is the one Page grid portals to <body>.
  assert.match(read('../src/components/PageGridSettings.jsx'), /closest\?\.\('\.value-select__menu'\)/);
});

test('#1954: on a phone the marks-hidden chip stands above the sheet bar', () => {
  const css = read('../src/styles/marksHidden.css');
  assert.match(css, /body:has\(\.sheet-set-bar\.is-phone\) #root > \.marks-hidden-chip \{\s*bottom: calc\(var\(--mobile-dock-bar-height, 46px\) \+ 68px\);/);
  assert.match(css, /body:has\(\.sheet-set-bar\.is-phone\):has\(\.pinned-dock-shell\.is-phone\) #root > \.marks-hidden-chip \{\s*bottom: calc\(var\(--mobile-dock-bar-height, 46px\) \+ 124px\);/);
  // The bar it clears: 44px buttons + 3px padding + 1px border = 52px, at dock + 8px (or + 64px).
  const bar = read('../src/sheets/sheetSet.css');
  assert.match(bar, /\.sheet-set-bar\.is-phone \{\s*bottom: calc\(var\(--mobile-dock-bar-height, 46px\) \+ 8px\);/);
  assert.match(bar, /bottom: calc\(var\(--mobile-dock-bar-height, 46px\) \+ 64px\);/);
  assert.match(bar, /\.sheet-set-bar\.is-phone \.sheet-set-bar__picker \{ height: 44px;/);
  assert.match(bar, /\.sheet-set-bar \{[^}]*padding: 3px;[^}]*border: 1px solid/);
  // 8 + 52 + 8 = 68 and 64 + 52 + 8 = 124.
  assert.equal(8 + 44 + 3 * 2 + 1 * 2 + 8, 68);
  assert.equal(64 + 44 + 3 * 2 + 1 * 2 + 8, 124);
});

test('#1955: + Page comment on a phone closes the Comments sheet, keeping the tool armed', () => {
  const src = read('../src/sidebar/CommentsPanel.jsx');
  const fn = src.slice(src.indexOf('const newPageComment = () => {'), src.indexOf('const newPageCommentLabel'));
  assert.match(fn, /if \(pageCommentsOne && requestPageCommentPin\(\)\) \{[\s\S]*if \(typeof onRequestSheetClose === 'function'\) onRequestSheetClose\(\);\s*return;/);
  // Only the phone passes the close (desktop keeps its side panel).
  assert.match(read('../src/PDFSidebar.jsx'), /onRequestSheetClose=\{mobileMode \? requestSheetClose : undefined\}/);
});

test('#1956: the phone rail disables draw tools when the person cannot draw', () => {
  const src = read('../src/mobile/MobilePdfViewerChrome.jsx');
  assert.match(src, /const railToolViewOnly = \(tool\) => bottomToolbarApi\?\.canDraw === false\s*&& !\(tool\.id === 'pin' && bottomToolbarApi\?\.canWriteComments === true\);/);
  // Both rail branches (shape tools and the rest) use it, for the look and the press.
  assert.equal((src.match(/disabled=\{railToolViewOnly\(tool\)\}/g) || []).length, 1, 'shape tools');
  assert.equal((src.match(/disabled=\{tool\.disabled \|\| railToolViewOnly\(tool\)\}/g) || []).length, 1, 'other tools');
  assert.equal((src.match(/if \(railToolViewOnly\(tool\)\) return;/g) || []).length, 1);
  assert.equal((src.match(/if \(tool\.disabled \|\| railToolViewOnly\(tool\)\) return;/g) || []).length, 1);
});

test('#1956: only a Commenter keeps Page comment; everyone who can draw keeps every tool', () => {
  const railToolViewOnly = (api) => (tool) => api?.canDraw === false
    && !(tool.id === 'pin' && api?.canWriteComments === true);
  const commenter = railToolViewOnly({ canDraw: false, canWriteComments: true });
  const viewer = railToolViewOnly({ canDraw: false, canWriteComments: false });
  const editor = railToolViewOnly({ canDraw: true, canWriteComments: true });
  assert.equal(commenter({ id: 'callout' }), true);
  assert.equal(commenter({ id: 'text' }), true);
  assert.equal(commenter({ id: 'pin' }), false);
  assert.equal(viewer({ id: 'pin' }), true);
  assert.equal(editor({ id: 'callout' }), false);
  assert.equal(railToolViewOnly(null)({ id: 'pen' }), false, 'no toolbar yet: nothing greyed');
});

test('#1956 (desktop): the Text row greys draw tools for someone who cannot draw', () => {
  const src = read('../src/PDFViewer.jsx');
  const start = src.indexOf('const viewOnlyTool = !canRestoreFromHistory;');
  assert.ok(start > 0, 'the Text row checks draw permission');
  const row = src.slice(start, start + 6000);
  const click = row.slice(row.indexOf('const onMainClick'), row.indexOf('const onMainClick') + 200);
  assert.match(click, /if \(viewOnlyTool\) return;/, 'a press on a greyed tool does nothing');
  assert.match(row, /aria-disabled=\{viewOnlyTool \|\| undefined\}/);
  assert.match(row, /chromeTip\(viewOnlyTool \? 'View only' :/);
});
