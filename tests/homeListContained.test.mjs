// 300 files: every scrolled frame laid out all rows again (43ms median, 109ms
// worst) through the page's nested grids, until the card's size stopped
// depending on its list (19ms median after).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the Home list cards take their size from the window, never from the list', () => {
  const css = fs.readFileSync(new URL('../src/home/hub.css', import.meta.url), 'utf8');
  assert.match(css, /:is\(\.documents-desktop-card, \.archive-desktop-card\) \{\s*container-type: inline-size;\s*contain: size layout;/);
  for (const file of ['DocumentsLedger.jsx', 'ArchiveScreen.jsx']) {
    const src = fs.readFileSync(new URL(`../src/home/${file}`, import.meta.url), 'utf8');
    assert.match(src, /className="card (documents|archive)-desktop-card" style=\{\{[^\n]*height: '100%'/);
  }
});
