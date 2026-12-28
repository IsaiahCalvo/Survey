import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clampNewTextBoxToPage, textBoxTopOnPage } from '../src/utils/textEditCommit.js';

test('new text box near right/bottom edge is pulled fully onto the page', () => {
  assert.deepEqual(
    clampNewTextBoxToPage({ left: 580, top: 780, width: 160, height: 30, pageWidth: 612, pageHeight: 792 }),
    { left: 452, top: 762 },
  );
});

test('in-page box is unchanged; negative coords pin to 0; oversize pins to 0', () => {
  assert.deepEqual(clampNewTextBoxToPage({ left: 100, top: 50, width: 160, height: 30, pageWidth: 612, pageHeight: 792 }), { left: 100, top: 50 });
  assert.deepEqual(clampNewTextBoxToPage({ left: -10, top: -5, width: 160, height: 30, pageWidth: 612, pageHeight: 792 }), { left: 0, top: 0 });
  assert.deepEqual(clampNewTextBoxToPage({ left: 50, top: 50, width: 900, height: 30, pageWidth: 612, pageHeight: 792 }), { left: 0, top: 50 });
});

test('unknown page size leaves position alone', () => {
  assert.deepEqual(clampNewTextBoxToPage({ left: 700, top: 10, width: 160, height: 30, pageWidth: 0, pageHeight: undefined }), { left: 700, top: 10 });
});

test('phone and desktop share one single-name default font (Helvetica)', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  const m = viewer.match(/const base = \{\s*fontColor: '#1e293b',\s*fontFamily: '([^']+)'/);
  assert.ok(m, 'textStyleDefaults initializer not found');
  assert.equal(m[1], 'Helvetica');
  const overlay = readFileSync(new URL('../src/components/TextEditOverlay.jsx', import.meta.url), 'utf8');
  assert.match(overlay, /const DEFAULT_FONT_FAMILY = 'Helvetica';/);
  assert.match(overlay, /clampNewTextBoxToPage\(/);
});

test('a new text box starts plain black and a new callout takes its own Aa row, bold on a phone and Arial 14 on a computer', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /const callout = \{ \.\.\.base, verticalAlign: 'middle' \};\s*return \{ text: \{ \.\.\.base, fontColor: NEW_TEXT_BOX_FONT_COLOR, bold: false \}, callout: mobileMode \? callout : \{ \.\.\.callout, fontFamily: 'Arial', fontSize: 14, bold: false \} \};/);
  assert.match(viewer, /newTextStyle=\{textStyleDefaultsByTool\.text\}/);
  assert.match(viewer, /bold: textStyleDefaultsByTool\.callout\.bold,/);
  // On a computer too: the row used to be read in mobileMode only.
  assert.doesNotMatch(viewer, /\.\.\.\(mobileMode \? \{\s*fontColor: textStyleDefaultsByTool/);
  assert.match(viewer, /setTextStyleDefaultsByTool\(\(prev\) => \(\{ \.\.\.prev, \[textStyleTool\]: write\.defaults \}\)\)/);
});

test('a text box moves up, not off the page, as its words grow (KAL-1018)', () => {
  const at = { top: 760, startHeight: 30, pageHeight: 792 };
  assert.equal(textBoxTopOnPage({ ...at, height: 100 }), 692);
  assert.equal(textBoxTopOnPage({ ...at, height: 30 }), 760, 'back where it was when the words go');
  assert.equal(textBoxTopOnPage({ ...at, height: 900 }), 0);
  assert.equal(textBoxTopOnPage({ ...at, top: 780, height: 100 }), 780, 'one that hung off stays');
  assert.equal(textBoxTopOnPage({ ...at, angle: 90, height: 100 }), 760, 'a tilted one stays');
  assert.equal(textBoxTopOnPage({ ...at, height: 100, pageHeight: undefined }), 760);
});
