import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const component = await readFile(new URL('../src/components/AnnotationDropdown.jsx', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/components/AnnotationDropdown.css', import.meta.url), 'utf8');
const sizeControl = await readFile(new URL('../src/components/AnnotationSizeControl.jsx', import.meta.url), 'utf8');
const appShell = await readFile(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');

test('annotation dropdowns share the Width preset surface and Radix behavior', () => {
  assert.match(component, /@radix-ui\/react-popover/);
  assert.match(component, /data-annotation-dropdown-popover="true"/);
  assert.match(component, /role="listbox"/);
  assert.match(component, /role="option"/);
  assert.match(component, /event\.key === 'ArrowDown'/);
  assert.match(component, /event\.key === 'Enter' \|\| event\.key === ' '/);
  assert.match(component, /if \(preserveFocus\) event\.preventDefault\(\)/);
  assert.match(component, /event\.stopPropagation\(\)/);
  assert.match(component, /onMouseDownCapture/);
  assert.match(component, /onPointerDownCapture/);
  assert.match(component, /onOpenAutoFocus/);
  assert.match(component, /onCloseAutoFocus/);
  assert.match(component, /keepEditorFocusForCycleRef/);
  assert.match(component, /editorFocusElementRef/);
  assert.match(component, /document\.querySelector\('\[contenteditable="plaintext-only"\]'\)/);
  assert.match(component, /focusTarget\?\.focus/);
  assert.match(component, /editorFocusElementRef\.current\.focus\(\{ preventScroll: true \}\)/);
  assert.match(component, /document\.activeElement\?\.closest\?\.\('\.annotation-dropdown, \.annotation-dropdown__popover'\)/);
  assert.match(component, /onPointerDownOutside/);
  assert.match(component, /onFocusOutside/);
  // DELIBERATE ASSERTION CHANGE (2026-09-17, revision-2 palette approved by the
  // owner): the popover's fill and edge are the shared --surface-2 /
  // --border-strong tokens now, not literal hexes. The fill also MOVED: it was
  // #0d0f14, darker than the bar the dropdown opens from and a different grey
  // from the Select menu beside it. Every popover in the app paints the same
  // surface now. What this test guards — that the two dropdowns share ONE
  // popover surface, edge, radius, shadow and row height — is unchanged, and
  // pinning the token rather than a hex is what makes them unable to drift.
  assert.match(css, /background: var\(--surface-2\)/);
  // DELIBERATE ASSERTION CHANGE (2026-10-30, launch audit): the edge is the
  // subtle --border every pop-up card shares (tokens.css: a card's edge is
  // decoration). The strong edge read as the light "white border" the owner
  // asked to remove everywhere. tests/popupCardEdge.test.mjs guards the rest.
  assert.match(css, /border: 1px solid var\(--border\)/);
  // DELIBERATE ASSERTION CHANGE (2026-10-04, polish pass): the shadow and the
  // corner are the shared --shadow-popover / --radius-md tokens now (owner
  // 2026-10-02 corner scale: "a card or a popup 8"), the same values every
  // other popup menu uses, instead of this card's own 0 10px 30px .48 and 9px.
  assert.match(css, /box-shadow: var\(--shadow-popover\)/);
  // DELIBERATE ASSERTION CHANGE (2026-09-21, pass 7 — owner-approved artboards
  // 8-15). Two numbers on this surface moved, and the boards are where they moved
  // to: a menu card is 9px round against the 10px pill it opens from (it was
  // 8px), and a menu ROW is 26px (it was 34px). What the test guards is
  // unchanged: the two dropdowns share ONE popover surface, edge, radius, shadow
  // and row height, and the row height is still spelled twice on purpose so the
  // literal here and the shared token cannot drift.
  assert.match(css, /border-radius: var\(--radius-md\)/);
  assert.match(css, /min-height: 26px/);
});

test('only numeric size menus render an input and all annotation menus are mutually exclusive', () => {
  assert.match(sizeControl, /<input \{\.\.\.inputProps\}/);
  assert.match(sizeControl, /open: controlledOpen/);
  assert.match(sizeControl, /onOpenChange/);
  assert.match(appShell, /open=\{openAnnotationDropdown === 'size'\}/);
  assert.match(appShell, /label="Style"/);
  // DELIBERATE ASSERTION CHANGE (2026-10-26, owner issue note #11): one pill
  // carries the arrowhead and the arrow ends ("Arrow ends" on an arrow,
  // "Arrowhead" on a callout, which has one end).
  assert.match(appShell, /label=\{isArrow \? 'Arrow ends' : 'Arrowhead'\}/);
  // DELIBERATE ASSERTION CHANGE (2026-09-21, pass 7): the ERASER's two kinds are
  // a segmented toggle on board 13, not a dropdown, and ARROW ENDS became a
  // dropdown of three on board 10 — so this list swaps one for the other. The
  // point of the list is that every menu in the chrome goes through the one
  // exclusive layer, which both of those still do.
  assert.match(appShell, /data-eraser-mode-toggle="true"/);
  assert.match(appShell, /label="Counter series"/);
  assert.match(appShell, /label="Font"/);
  assert.match(appShell, /label="Font size"/);
  // DELIBERATE ASSERTION CHANGE (KAL-1024, owner 2026-12-27: "polish ours
  // without having to complicate things"): board 12's six alignment buttons are
  // one button again, a menu of the nine spots, the same as over a selection.
  // The rule this list guards still holds: it goes through the one exclusive
  // layer, and no formatting control may steal the Fabric text selection, so
  // all three rich-text dropdowns carry preserveFocus.
  assert.match(appShell, /open=\{openAnnotationDropdown === 'text-align'\}/);
  assert.match(appShell, /<TextAlignGrid\b/);
  assert.doesNotMatch(appShell, /'Align left'|'Align to the top'/);
  assert.ok((appShell.match(/preserveFocus/g) || []).length >= 3, 'rich-text dropdowns must preserve the active Fabric selection');
  assert.match(appShell, /bottomToolbarApi\?\.setShowAnnotationColorPicker\?\.\(false\);\s*setOpenAnnotationDropdown\(null\);/);
  assert.match(appShell, /if \(!openAnnotationDropdown\) return;[\s\S]*setShowFontColorPicker\(false\)[\s\S]*setShowAnnotationColorPicker/);
  assert.match(appShell, /if \(!bottomToolbarApi\?\.showAnnotationColorPicker\) return;[\s\S]*setOpenAnnotationDropdown\(null\)/);
  assert.doesNotMatch(component, /<input/);
});

test('portaled Counter series rows suppress the underlying annotation context menu', () => {
  assert.match(component, /<Popover\.Content[\s\S]*\{\.\.\.markerProps\}/);
  assert.match(appShell, /dataMarker="data-counter-series-menu"/);
  assert.match(appShell, /outsideBoundarySelector="\[data-counter-series-context-menu\]"/);
});
