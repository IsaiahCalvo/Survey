// Opening a left panel must not move your picture (2026-12-27: it dropped 2px
// and went 0.5px right). Both feet hold an 8px foot, and the open band's left
// inset puts the 28px picture (2px of it outside its 24px box) where the 47px
// rail centres it: 9.5px. Browser proof: every panel, open and closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the open and the closed rail foot put your picture in one place', () => {
  const src = fs.readFileSync(new URL('../src/PDFSidebar.jsx', import.meta.url), 'utf8');
  const collapsed = src.slice(src.indexOf('data-presence-footer="collapsed"'));
  const expanded = src.slice(src.indexOf('data-presence-footer="expanded"'));
  assert.match(collapsed.slice(0, 300), /padding: '10px 6px 8px'/);
  assert.match(expanded.slice(0, 500), /padding: '8px 12px 8px 11\.5px'/);
  // One hold for the room over the band. Three of them, built side by side,
  // threw Toolbars and Keyboard shortcuts 80px up when a panel opened.
  assert.equal((src.match(/--rail-foot-hold/g) || []).length, 1);
  assert.equal((src.match(/RAIL_FOOT_KEEPS\b/g) || []).length, 2, 'its measure, and one use');
  assert.doesNotMatch(src, /data-rail-foot-room/);
});
