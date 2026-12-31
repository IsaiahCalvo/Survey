import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const chrome = readFileSync(new URL('../src/mobile/MobilePdfViewerChrome.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/mobile/mobilePdfViewer.css', import.meta.url), 'utf8');
const sheet = readFileSync(new URL('../src/mobile/PhoneSheet.jsx', import.meta.url), 'utf8');
const drawers = readFileSync(new URL('../src/mobile/phoneDrawers.css', import.meta.url), 'utf8');

test('the phone More menu fades at the foot while more rows sit below', () => {
  assert.match(chrome, /useMoreBelow\(moreMenuRef, moreOpen\)/);
  const fade = css.match(/__popover\.is-more::after \{([^}]*)\}/)?.[1] ?? '';
  assert.match(fade, /position: sticky/);
  assert.match(fade, /opacity: 0/);
  assert.match(fade, /pointer-events: none/);
  // Any room under it would make every menu scroll by that much, fade and all.
  assert.match(fade, /margin: -40px -6px 0;/);
  assert.match(css, /__popover\[data-more-below='true'\]::after \{ opacity: 1; \}/);
});

test('every phone drawer, Share too, fades at the foot while more rows sit below', () => {
  assert.match(sheet, /useMoreBelow\(scrollEl, open\)/);
  assert.match(drawers, /mask-image: linear-gradient\(to top, transparent, black var\(--more-below\)\)/);
  assert.match(drawers, /__scroll\[data-more-below='true'\] \{ --more-below: 40px; \}/);
});
