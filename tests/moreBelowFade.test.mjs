import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const chrome = readFileSync(new URL('../src/mobile/MobilePdfViewerChrome.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/mobile/mobilePdfViewer.css', import.meta.url), 'utf8');

test('the phone Share and More menus fade at the foot while more rows sit below', () => {
  assert.match(chrome, /useMoreBelow\(shareMenuRef, shareOpen\)/);
  assert.match(chrome, /useMoreBelow\(moreMenuRef, moreOpen\)/);
  const fade = css.match(/__popover:is\(\.is-more, \.is-share\)::after \{([^}]*)\}/)?.[1] ?? '';
  assert.match(fade, /position: sticky/);
  assert.match(fade, /opacity: 0/);
  assert.match(fade, /pointer-events: none/);
  // Any room under it would make every menu scroll by that much, fade and all.
  assert.match(fade, /margin: -40px -6px 0;/);
  assert.match(css, /__popover\[data-more-below='true'\]::after \{ opacity: 1; \}/);
});
