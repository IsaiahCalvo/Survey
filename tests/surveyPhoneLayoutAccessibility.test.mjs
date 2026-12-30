import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');

test('the Survey and tool strips use separate 44px hit bands', () => {
  const css = source('mobile/mobilePdfViewer.css');
  assert.match(css, /--mobile-survey-extra-band: 44px/);
  assert.match(css, /\.mobile-pdf-properties:not\(\.mobile-pdf-properties--survey\) \{\s*top: 44px/);
  assert.match(css, /\.mobile-pdf-properties \{\s*clip-path: inset\(0\)/);
});

test('the Expo sub-toolbar clears the mobile header', () => {
  assert.match(
    source('mobile/mobilePdfViewer.css'),
    /html\[data-native-shell="expo"\] \.mobile-pdf-work-area #chrome-sub-toolbar-host \{\s*top: max\(44px, var\(--app-chrome-top, 44px\)\) !important;/,
  );
});

test('the mobile text-mark toolbar is positioned from the header edge', () => {
  const shell = source('AppShell.jsx');
  assert.match(shell, /const chromeTopPx = `\$\{Math\.round\(topRect\.bottom\)\}px`;/);
  assert.match(shell, /setProperty\('--app-chrome-top', chromeTopPx\)/);
  const css = source('mobile/mobilePdfViewer.css');
  assert.match(css, /\.mobile-pdf-work-area #chrome-sub-toolbar-host \{[^}]*top: var\(--app-chrome-top,/);
});

test('phone page controls stay compact with full-height touch targets and View choices', () => {
  const css = source('mobile/mobilePdfViewer.css');
  assert.match(css, /--mobile-page-pill-w: 90px/);
  for (const part of ['nav', 'frac', 'chevron']) {
    const rule = css.split('.mobile-pdf-header__page-' + part + ' {')[1].split('}')[0];
    assert.match(rule, /height: 44px/);
    assert.match(rule, /width: 44px/);
  }
  assert.match(source('components/ViewStripMenu.css'), /@media \(pointer: coarse\) \{\s*\.view-drawer__cell \{ min-height: 44px/);
});

test('the full-screen media dialog traps focus and opens on Close', () => {
  const viewer = source('components/SurveyMediaStrip.jsx');
  assert.match(viewer, /useFocusTrap\(dialogRef, Boolean\(item\), \{ onEscape: onClose \}\)/);
  assert.match(viewer, /ref=\{dialogRef\}[^>]+role="dialog" aria-modal="true"/);
  assert.match(viewer, /data-autofocus=""[^>]+aria-label="Close viewer"/);
});

test('a screen reader comes into the phone View card and back to its button', () => {
  const card = source('components/ViewStripMenu.jsx');
  assert.match(card, /tabIndex=\{phone \? -1 : undefined\}/);
  assert.match(card, /if \(!open \|\| !phone\) return undefined;\s*const card = cardRef\.current;\s*card\?\.focus\(\{ preventScroll: true \}\);/);
  assert.match(card, /card\?\.contains\(at\)\) buttonRef\.current\?\.focus\(\{ preventScroll: true \}\);/);
});

test("a row's menu on Home says what it is", () => {
  assert.match(source('home/DocumentsLedger.jsx'), /role="menu"\s*aria-label="Actions"/);
});
