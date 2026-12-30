// KAL-1055: a very large sheet can say that one unit of its page is two points
// (/UserUnit 2). The viewer shows it twice as large, and marks are kept in that
// size: an exported file put them at twice their place, half of them off the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from 'pdf-lib';
import { savePDFWithAnnotationsPdfLib, savePDFWithFlattenedRegularAnnotationsForPrint } from '../src/utils/pdfAnnotationsPdfLib.js';
import { openAtShownSize } from '../src/utils/pdfUserUnit.js';
import { shownPageSize } from '../supabase/functions/_shared/suite/pdfShownBox.js';

const largeSheet = async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  page.drawRectangle({ x: 10, y: 10, width: 50, height: 50 });
  page.node.set(PDFName.of('UserUnit'), PDFNumber.of(2));
  return doc;
};
const rect = { type: 'Rect', id: 'a', data: { id: 'a' }, left: 200, top: 400, width: 200, height: 100, stroke: '#ff0000', strokeWidth: 2, scaleX: 1, scaleY: 1, originX: 'left', originY: 'top' };
const sizes = { 1: { width: 1224, height: 1584 } };
const bytesOf = async (out) => (out instanceof Uint8Array ? out : new Uint8Array(await (out?.arrayBuffer ? out.arrayBuffer() : out.bytes)));

test('a mark lands on its spot of a sheet with a larger unit, and the sheet keeps its size', async () => {
  const file = new Blob([await (await largeSheet()).save()]);
  const doc = await PDFDocument.load(await bytesOf(await savePDFWithAnnotationsPdfLib(file, { 1: { objects: [rect] } }, sizes, null, { returnBytes: true })));
  const page = doc.getPage(0);
  assert.deepEqual(shownPageSize(page), { width: 1224, height: 1584 });
  assert.deepEqual(page.getMediaBox(), { x: 0, y: 0, width: 612, height: 792 });
  const [x0, y0, x1, y1] = doc.context.lookup(page.node.Annots().get(0)).lookup(PDFName.of('Rect'), PDFArray).asArray().map((n) => n.asNumber());
  // 200 of 1224 across and 400 of 1584 down is 100 and 200 in the page's own units.
  assert.ok(Math.abs(x0 - 100) < 1.5 && Math.abs(x1 - 200) < 1.5 && Math.abs(y1 - 592) < 1.5 && Math.abs(y0 - 542) < 1.5, [x0, y0, x1, y1].join());
});

test('the printed file keeps the sheet as large as it was', async () => {
  const file = new Blob([await (await largeSheet()).save()]);
  const doc = await PDFDocument.load(await bytesOf(await savePDFWithFlattenedRegularAnnotationsForPrint(file, { 1: { objects: [rect] } }, sizes, { returnBytes: true })));
  assert.deepEqual(shownPageSize(doc.getPage(0)), { width: 1224, height: 1584 });
});

test('the marks the sheet had stay where they were, and a new link names its spot in the page\'s own units', async () => {
  const doc = await largeSheet(); const page = doc.getPage(0); const { context } = doc;
  const link = (rectangle, extra) => context.register(context.obj({ Type: 'Annot', Subtype: 'Link', Rect: rectangle, ...extra }));
  page.node.set(PDFName.of('Annots'), context.obj([link([10, 20, 30, 40], { Dest: [page.ref, 'XYZ', 5, 700, null] })]));
  const back = openAtShownSize(doc);
  assert.deepEqual(page.getMediaBox(), { x: 0, y: 0, width: 1224, height: 1584 });
  page.node.Annots().push(link([100, 100, 200, 200], { A: { S: 'GoTo', D: [page.ref, 'XYZ', 60, 800, null] } }));
  back();
  const [old, made] = page.node.Annots().asArray().map((ref) => context.lookup(ref, PDFDict));
  const numbers = (array) => array.asArray().filter((n) => n instanceof PDFNumber).map((n) => n.asNumber());
  assert.deepEqual([numbers(old.lookup(PDFName.of('Rect'))), numbers(old.lookup(PDFName.of('Dest')))], [[10, 20, 30, 40], [5, 700]]);
  assert.deepEqual([numbers(made.lookup(PDFName.of('Rect'))), numbers(made.lookup(PDFName.of('A')).lookup(PDFName.of('D')))], [[50, 50, 100, 100], [30, 400]]);
});

test('an everyday file is left alone', async () => {
  const doc = await PDFDocument.create(); const page = doc.addPage([612, 792]);
  openAtShownSize(doc)();
  assert.equal(page.node.get(PDFName.of('CropBox')), undefined);
  assert.deepEqual(shownPageSize(page), { width: 612, height: 792 });
});
