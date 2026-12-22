// #2403: on a phone the guest try-out notice (12 s, under the top bar) sat
// over the zoom menu and the View card, so their rows could not be tapped.
// While a viewer control is open, the notice drops under the chrome's layers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const phoneBlock = css.slice(css.indexOf('/* PHONE TOASTS'), css.indexOf('/* PHONE: the "Document locked" banner'));

test('an open viewer control drops the phone toast stack under the chrome', () => {
  const rule = phoneBlock.match(/html\.survey-viewer-open:has\(\.mobile-pdf-header \[aria-haspopup\]\[aria-expanded="true"\]\) \.app-toast-host \{\s*z-index: (\d+) !important;/);
  // Only a top bar menu: a sheet's toggle (Pages) also says aria-expanded,
  // and its dimmed backdrop would cover the notice's Sign in.
  assert.doesNotMatch(phoneBlock, /:has\(\[aria-expanded="true"\]\) \.app-toast-host/);
  assert.ok(rule, 'the rule sits in the phone toast block');
  const z = Number(rule[1]);
  // Under the rails' hosts (5600), the header (5900) and the View card (6100).
  assert.ok(z < 5600, `toast z-index ${z} must be under the chrome's layers`);
  const header = readFileSync(new URL('../src/mobile/mobilePdfViewer.css', import.meta.url), 'utf8');
  assert.match(header, /\.mobile-pdf-header \{[^}]*z-index: 5900;/);
  const view = readFileSync(new URL('../src/components/ViewStripMenu.css', import.meta.url), 'utf8');
  assert.match(view, /z-index: 6100;/);
});

test('the zoom menu and the View card say they are open', () => {
  const chrome = readFileSync(new URL('../src/mobile/MobilePdfViewerChrome.jsx', import.meta.url), 'utf8');
  assert.match(chrome, /aria-label="Zoom and fit options"[\s\S]{0,80}aria-expanded=\{zoomOpen\}/);
  assert.match(chrome, /aria-label="View"[\s\S]{0,80}aria-expanded=\{open\}/);
});

test('the Pages sheet toggle is not a top bar menu, so the notice stays over its backdrop', () => {
  const chrome = readFileSync(new URL('../src/mobile/MobilePdfViewerChrome.jsx', import.meta.url), 'utf8');
  const hub = chrome.match(/<button[^>]*?aria-label="Open pages, search, and bookmarks"[\s\S]*?>/);
  assert.ok(hub, 'the Pages toggle is there');
  assert.doesNotMatch(hub[0], /aria-haspopup/);
  assert.doesNotMatch(hub[0], /mobile-pdf-header/);
});

test('the phone Export sheet hides the page toasts and shows its own above its buttons (#2413, #2483)', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const host = readFileSync(new URL('../src/components/ToastHost.jsx', import.meta.url), 'utf8');
  assert.match(css, /body:has\(\.pdft-card\) \.app-toast:not\(\[data-over-sheet\]\) \{ display: none; \}/);
  assert.match(css, /body:has\(\.pdft-card\) \.app-toast-host \{\s*top: auto !important;/);
  assert.match(host, /querySelector\('\.pdft-card'\)\) overSheetRef\.current\.add\(id\)/);
});
