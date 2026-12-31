import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');

// Bolder words are wider: a tab that turned bold when picked pushed the tabs
// after it 2 px along (found by the "nothing snaps" eval, KAL-1053). The fill
// and the ink say which one is picked.
test('a tab in a row as wide as its words has one weight, picked or not', () => {
  assert.doesNotMatch(read('home/TemplatesEditor.jsx'), /fontWeight: (isOn|openMod === mi) \?/);
  const library = read('markLibrary/MarkLibraryPanel.css');
  for (const name of ['mark-library__tab', 'mark-library-tag-chip']) assert.doesNotMatch(library.match(new RegExp(`\\.${name}\\.is-active \\{[^}]*\\}`))[0], /font-weight/);
});

test('the Issues bar is as tall with its search field as without it, so an empty list moves nothing', () => {
  assert.match(read('projectItems/projectItems.css'), /\.project-items__bar \{[^}]*box-sizing: border-box; min-height: 44px;/);
});
