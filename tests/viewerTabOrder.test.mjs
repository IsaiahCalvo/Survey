import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

// Dragging the open document's tab to the right landed it on page 1: the
// viewers were drawn in tab-strip order, so React moved the page's DOM node
// and the browser threw its scroll away.
test('the open documents are drawn in one fixed order, whatever the tab strip shows', () => {
  const src = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  const at = src.indexOf('data-viewer-tab={tab.id}');
  assert.notEqual(at, -1);
  const loop = src.slice(src.lastIndexOf('.map(tab => {', at) - 90, at);
  assert.match(loop, /\[\.\.\.tabs\]\.sort\(\(a, b\) => \(String\(a\.id\) < String\(b\.id\) \? -1 : 1\)\)\.map/);
});
