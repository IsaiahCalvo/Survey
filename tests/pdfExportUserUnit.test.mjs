// A very large sheet can say that one of its units is more than one point
// (/UserUnit, PDF 32000-1 14.11.2). pdf.js shows such a page that many times
// bigger, so the app's marks are in points. The export wrote those points as if
// they were units: a mark on a "2" page landed twice as far down and across, at
// twice the size, and one on a turned page fell off the sheet (KAL-1018).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDict, PDFDocument, PDFName, PDFNumber } from 'pdf-lib';

import {
  savePDFWithAnnotationsPdfLib,
  savePDFWithFlattenedRegularAnnotationsForPrint,
} from '../src/utils/pdfAnnotationsPdfLib.js';

const makeFile = async ({ unit, rotate = 0, crop = [0, 0, 600, 400] }) => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([800, 600]);
  page.node.set(PDFName.of('CropBox'), doc.context.obj(crop));
  page.node.set(PDFName.of('Rotate'), doc.context.obj(rotate));
  if (unit) page.node.set(PDFName.of('UserUnit'), PDFNumber.of(unit));
  const bytes = await doc.save();
  return { name: 'unit.pdf', bytes, arrayBuffer: async () => Uint8Array.from(bytes).buffer };
};

const quiet = async (fn) => {
  const { log, warn } = console; const before = globalThis.window;
  console.log = () => {}; console.warn = () => {}; globalThis.window = {};
  try { return await fn(); } finally { console.log = log; console.warn = warn; globalThis.window = before; }
};
const exportMarks = async (spec, size, objects) => {
  const file = await makeFile(spec);
  const bytes = await quiet(() => savePDFWithAnnotationsPdfLib(file, { 1: { objects } }, { 1: size }, null,
    { returnBytes: true, actionType: 'pdf-export', documentId: 'unit' }));
  const doc = await PDFDocument.load(bytes);
  const annots = doc.getPage(0).node.Annots();
  return (annots?.asArray() || []).map((ref) => doc.context.lookup(ref, PDFDict));
};
const numbers = (dict, key) => dict.lookup(PDFName.of(key)).asArray().map((n) => n.asNumber());
// Rects carry a small margin for the line; the middle is exact.
const middle = ([a, b, c, d]) => [(a + c) / 2, (b + d) / 2];
const near = (got, want, by, label) => got.forEach((value, i) => assert.ok(Math.abs(value - want[i]) <= by, `${label}: ${got} vs ${want}`));

const box = { id: 'box', type: 'rect', left: 200, top: 100, width: 300, height: 160, stroke: '#c42747', strokeWidth: 8, fill: 'transparent' };
const words = { id: 'words', type: 'textbox', left: 200, top: 100, width: 300, height: 160, text: 'North door', fontSize: 40, fontFamily: 'Helvetica', fill: '#c42747' };
const highlight = { id: 'hl', type: 'rect', exportType: 'highlight', left: 200, top: 100, width: 300, height: 40, fill: '#ffee00',
  data: { type: 'text-markup', markupType: 'highlight', quads: [{ x1: 200, y1: 100, x2: 500, y2: 100, x3: 200, y3: 140, x4: 500, y4: 140 }] } };

for (const [rotate, size, want] of [
  [0, { width: 1200, height: 800 }, [175, 310]],
  [90, { width: 800, height: 1200 }, [90, 175]],
  [180, { width: 1200, height: 800 }, [425, 90]],
  [270, { width: 800, height: 1200 }, [510, 225]],
]) {
  test(`unit 2, turned ${rotate}: a box is written where it was drawn`, async () => {
    const [mark] = await exportMarks({ unit: 2, rotate }, size, [box]);
    assert.ok(mark, 'the box is in the file');
    near(middle(numbers(mark, 'Rect')), want, 0.01, 'middle');
    const rect = numbers(mark, 'Rect');
    assert.ok(Math.max(rect[2] - rect[0], rect[3] - rect[1]) < 160, `not twice the size: ${rect}`);
    assert.equal(numbers(mark, 'Border')[2], 4, 'an 8 point line is 4 units');
  });
}

test('unit 2: the size of the letters goes with the page', async () => {
  const [mark] = await exportMarks({ unit: 2 }, { width: 1200, height: 800 }, [words]);
  assert.match(mark.lookup(PDFName.of('DA')).decodeText(), /\b20 Tf\b/);
  near(middle(numbers(mark, 'Rect')), [175, 310], 0.5, 'middle');
});

test('unit 2: a highlight sits on its words', async () => {
  const [mark] = await exportMarks({ unit: 2 }, { width: 1200, height: 800 }, [highlight]);
  near(numbers(mark, 'QuadPoints'), [100, 350, 250, 350, 100, 330, 250, 330], 0.01, 'quads');
});

test('a page with no unit is written as before', async () => {
  const [mark] = await exportMarks({ unit: 0 }, { width: 600, height: 400 }, [box]);
  near(middle(numbers(mark, 'Rect')), [350, 220], 0.01, 'middle');
  assert.equal(numbers(mark, 'Border')[2], 8);
});

test('unit 2: the flattened copy draws at half the numbers', async () => {
  const file = await makeFile({ unit: 2 });
  const bytes = await quiet(() => savePDFWithFlattenedRegularAnnotationsForPrint(file, { 1: { objects: [box] } }, { 1: { width: 1200, height: 800 } }, { returnBytes: true }));
  const { decodePDFRawStream } = await import('pdf-lib');
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPage(0).node.Contents();
  const text = (contents.asArray?.() || [contents]).map((ref) => {
    const stream = doc.context.lookup(ref);
    return Buffer.from(stream.contents ? decodePDFRawStream(stream).decode() : stream.getUnencodedContents()).toString('latin1');
  }).join('\n');
  assert.match(text, /(^|\s)0\.5 -?0 -?0 0\.5 -?0 -?0 cm/, 'page points are halved on the way in');
});
