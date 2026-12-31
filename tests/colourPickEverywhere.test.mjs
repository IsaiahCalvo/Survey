import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { equationColorOrDefault, EQUATION_DEFAULT_COLOR } from '../src/utils/equation.js';

// Owner 2026-12-31 (KAL-1076): "Anywhere where the user is allowed to select a
// color, they should have a color picker."
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('every row of quick colors can open the picker', () => {
  for (const path of ['src/components/SelectionPropertiesPanel.jsx', 'src/components/SelectionQuickBar.jsx', 'src/AppShell.jsx', 'src/mobile/MobilePdfViewerChrome.jsx']) {
    const src = read(path);
    const rows = [...src.matchAll(/<QuickColourDots\b[\s\S]*?\/>/g)];
    for (const [row] of rows) assert.match(row, /onOpenPicker/, `${path}: ${row.slice(0, 160)}`);
  }
  assert.equal([...read('src/components/SelectionPropertiesPanel.jsx').matchAll(/<ColourDots\b/g)].length, 4);
});

test('no screen falls back to the browser’s own color field', () => {
  for (const path of ['src/projectPhotos/PhotoMarkupEditor.jsx', 'src/components/EquationHost.jsx']) {
    assert.match(read(path), /<ColourDisc\b/);
    assert.doesNotMatch(read(path), /type="color"/);
  }
});

test('an equation keeps any color the picker gives', () => {
  assert.equal(equationColorOrDefault('#12ab9f'), '#12AB9F');
  assert.equal(equationColorOrDefault('red"/><script>'), EQUATION_DEFAULT_COLOR);
  assert.equal(equationColorOrDefault(''), EQUATION_DEFAULT_COLOR);
});
