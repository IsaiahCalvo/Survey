// #2403: on a phone the guest try-out notice (12 s, under the top bar) sat
// over the zoom menu and the View card, so their rows could not be tapped.
// While a viewer control is open, the notice drops under the chrome's layers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const phoneBlock = css.slice(css.indexOf('/* PHONE TOASTS'), css.indexOf('/* PHONE: the "Document locked" banner'));

test('an open viewer control drops the phone toast stack under the chrome', () => {
  const rule = phoneBlock.match(/html\.survey-viewer-open:has\(\[aria-expanded="true"\]\) \.app-toast-host \{\s*z-index: (\d+) !important;/);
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
