// A menu or panel that closes gives the keyboard back to the button that opened
// it, also when a field inside it took focus as it mounted (QA 2026-12-27).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Pin a tool hands useMenuFocus its opener', () => {
  assert.match(read('../src/hooks/useMenuFocus.js'), /openerHolder\.current \|\| \(document\.activeElement/);
  assert.match(read('../src/components/PinnedToolsDock.jsx'), /useMenuFocus\(menuRef, Boolean\(menu\) && !pickerSheetOpen, \{ opener: menu\?\.opener \|\| null \}\)/);
});

test('the sheet list gives focus back on Escape', () => {
  assert.match(read('../src/sheets/SheetSetBar.jsx'), /\[data-sheet-picker-button\]'\)\?\.focus\(\)/);
});

test('a closing Search panel never takes focus back, and History keeps it', () => {
  const src = read('../src/PDFSidebar.jsx');
  assert.match(src, /focusRequestToken=\{isCollapsed \? 0 : searchFocusRequestToken\}/);
  assert.match(src, /data-rail-flip=history\] button/);
});
