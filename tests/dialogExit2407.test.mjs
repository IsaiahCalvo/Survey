// #2407 / #2409: the Export PDF and Share dialogs and the Measure depth card
// vanished in one frame on Escape, and focus fell to the Home tab. They take
// the 120 ms dialog exit (SUITE-RULES "Motion") and focus goes back to the
// control that led to them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { playExit } from '../src/hooks/useMenuExit.js';
import { returnFocusTarget } from '../src/hooks/useFocusTrap.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

function fakeNode() {
  const attrs = new Map();
  const listeners = new Map();
  const node = {
    isConnected: false,
    style: {},
    removed: false,
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
    getAttribute: (k) => attrs.get(k) ?? null,
    querySelectorAll: () => [],
    addEventListener: (type, fn) => listeners.set(type, fn),
    remove() { node.removed = true; node.isConnected = false; },
    fire: (type, target = node) => listeners.get(type)?.({ target }),
  };
  return node;
}

test('a closed dialog is laid back as a dialog exit and dropped when it ends', () => {
  const node = fakeNode();
  const parent = { isConnected: true, appendChild: (n) => { n.isConnected = true; } };
  assert.equal(playExit(node, parent, null, 'dialog'), node);
  assert.equal(node.getAttribute('data-motion-state'), 'closing');
  assert.equal(node.getAttribute('data-motion-kind'), 'dialog');
  assert.equal(node.getAttribute('inert'), '');
  node.fire('animationend');
  assert.equal(node.removed, true);
});

function el(name, { connected = true, hidden = false } = {}) {
  return { name, isConnected: connected, focus() {}, closest: () => (hidden ? {} : null) };
}

test('focus goes back to the opener when it can still take it', () => {
  const opener = el('Share or export');
  assert.equal(returnFocusTarget(opener, null, [el('other')]), opener);
});

test('a gone opener hands focus to the newest control still in the page', () => {
  const menuRow = el('Export PDF…', { connected: false });
  const share = el('Share or export');
  const closing = el('closing copy', { hidden: true });
  const container = { contains: (x) => x.name === 'inside' };
  const history = [el('Home tab'), share, closing, el('inside')];
  assert.equal(returnFocusTarget(menuRow, container, history), share);
});

test('the dialog own field is never the place focus goes back to', () => {
  const field = el('Depth');
  const measure = el('Measure');
  const container = { contains: (x) => x === field };
  assert.equal(returnFocusTarget(field, container, [measure, field]), measure);
});

test('each dialog its caller unmounts plays the exit from its scrim', () => {
  const pairs = [
    ['../src/components/ExportPdfDialog.jsx', 'overlayRef', 'useDialogExit(overlayRef, open)'],
    ['../src/home/ShareModal.jsx', 'scrimRef', 'useDialogExit(scrimRef, open)'],
    ['../src/components/MeasureDepthDialog.jsx', 'scrimRef', 'useDialogExit(scrimRef)'],
  ];
  for (const [file, ref, call] of pairs) {
    const src = read(file);
    assert.ok(src.includes(call), `${file} calls ${call}`);
    assert.ok(src.includes(`ref={${ref}}`), `${file} puts ${ref} on its root`);
  }
});

test('useFocusTrap sends focus back through returnFocusTarget', () => {
  const src = read('../src/hooks/useFocusTrap.js');
  assert.match(src, /openerRef\.current = returnFocusTarget\(openerRef\.current, containerRef\.current\);[\s\S]{0,120}focusQuietly\(openerRef\.current\);/);
});
