// Codex's wave 1 recheck (Dec 2): the phone skipped the pressed step, the
// opacity rows were smaller than the suite menu rows, and a page click left
// the Pen type and Opacity menus open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFingerPress } from '../src/utils/glyphOnlyButtons.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function fakeDoc() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); },
    fire(type, event) { listeners.get(type)?.(event); },
  };
}

function fakeButton({ disabled = false, ariaDisabled = null } = {}) {
  const attrs = new Map();
  if (ariaDisabled) attrs.set('aria-disabled', ariaDisabled);
  const el = {
    disabled,
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    hasAttribute: (k) => attrs.has(k),
  };
  el.closest = () => el;
  return el;
}

test('#1983 phone: a finger marks the button at once and lets go on up or cancel', () => {
  const doc = fakeDoc();
  const stop = installFingerPress(doc);
  const button = fakeButton();
  doc.fire('pointerdown', { pointerType: 'touch', target: button });
  assert.equal(button.hasAttribute('data-press'), true);
  doc.fire('pointerup', {});
  assert.equal(button.hasAttribute('data-press'), false);
  doc.fire('pointerdown', { pointerType: 'pen', target: button });
  assert.equal(button.hasAttribute('data-press'), true);
  doc.fire('pointercancel', {});
  assert.equal(button.hasAttribute('data-press'), false);
  stop();
  assert.equal(doc.listeners.size, 0);
});

test('phone: a held row lets go of its pressed fill though its lift is swallowed on the window', () => {
  // The menu a hold opens stops the lift before it reaches the document.
  const doc = fakeDoc();
  doc.defaultView = fakeDoc();
  const stop = installFingerPress(doc);
  const row = fakeButton();
  doc.fire('pointerdown', { pointerType: 'touch', target: row });
  doc.defaultView.fire('pointerup', {});
  assert.equal(row.hasAttribute('data-press'), false);
  stop();
  assert.equal(doc.defaultView.listeners.size, 0);
});

test('#1983 phone: a mouse and a disabled button are never marked', () => {
  const doc = fakeDoc();
  installFingerPress(doc);
  const button = fakeButton();
  doc.fire('pointerdown', { pointerType: 'mouse', target: button });
  assert.equal(button.hasAttribute('data-press'), false);
  const off = fakeButton({ disabled: true });
  doc.fire('pointerdown', { pointerType: 'touch', target: off });
  assert.equal(off.hasAttribute('data-press'), false);
  const ariaOff = fakeButton({ ariaDisabled: 'true' });
  doc.fire('pointerdown', { pointerType: 'touch', target: ariaOff });
  assert.equal(ariaOff.hasAttribute('data-press'), false);
  assert.doesNotThrow(() => installFingerPress(null)());
});

test('#1983 phone: the press rules repeat for the finger mark, at once', () => {
  const states = read('src/styles/states.css');
  assert.match(states, /:where\(button, \[role='button'\], \[role='tab'\], \[role='option'\]\)\[data-press\]:not\(:disabled\)/);
  assert.match(states, /\.mobile-survey-notes-save\)\[data-press\]:not\(:disabled\)[^{]*\{\s*background-color: var\(--accent-press\) !important;/);
  assert.match(states, /\.btn\.primary:not\(:disabled\)\[data-press\]/);
  assert.match(states, /html\[data-look="suite"\][^{]*:is\(\[data-glyph-only\], \.chrome-icon-btn\)[^{]*\[data-press\] \{\s*transition-duration: 0s;\s*background-color: var\(--pressed\) !important;/);
  const phone = read('src/mobile/mobilePdfViewer.css');
  assert.match(phone, /\.mobile-pdf-tools__button:not\(\[data-glyph-only\]\):not\(:disabled\)\[data-press\],/);
  assert.match(read('src/utils/glyphOnlyButtons.js'), /const stopPress = installFingerPress\(doc\);/);
});

test('the opacity slider keeps the shared popover and menu font', () => {
  assert.match(read('src/components/OpacityMenu.jsx'), /contentClassName="opacity-menu__popover"/);
  const css = read('src/components/OpacityMenu.css');
  assert.match(css, /\.opacity-menu__value \{[^}]*font: var\(--menu-font\);/);
});

test('a press on the page, or on a picked mark\'s bar, closes an open annotation menu', () => {
  const src = read('src/components/AnnotationDropdown.jsx');
  assert.match(src, /if \(hostRef\.current\?\.contains\(target\) \|\| contentRef\.current\?\.contains\(target\)\) return;/);
  assert.match(src, /if \(!target\?\.closest\?\.\('\[data-mobile-pdf-surface\], \.selection-quick-bar, \[data-annotation-color-trigger\]'\)\) return;\s*onOpenChange\?\.\(false\);/);
  assert.match(src, /document\.addEventListener\('pointerdown', onPagePress, true\);/);
});
