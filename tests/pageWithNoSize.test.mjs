import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName } from 'pdf-lib';
import { savePDFWithAnnotationsPdfLib } from '../src/utils/pdfAnnotationsPdfLib.js';
import { keepOnlyPages } from '../src/utils/exportPdfBytes.js';

const MEDIA = PDFName.of('MediaBox');
const file = async () => {
  const doc = await PDFDocument.create();
  doc.addPage([300, 200]);
  doc.addPage([300, 300]).node.delete(MEDIA);
  return doc.save();
};
const sizes = async (bytes) => (await PDFDocument.load(bytes)).getPages().map((page) => Object.values(page.getSize()).join('x'));

test('a page whose program left out its size exports as US Letter, as every reader shows it', async () => {
  const bytes = await file();
  const out = await savePDFWithAnnotationsPdfLib(new Blob([bytes]), {}, {}, null, { download: false, returnBytes: true });
  assert.deepEqual(await sizes(out?.bytes || out), ['300x200', '612x792']);
  assert.deepEqual(await sizes(await keepOnlyPages(bytes, [2])), ['612x792']);
});

test('a size with no room in it, a crop with none and an odd turn count for nothing, as on the screen', async () => {
  const doc = await PDFDocument.create();
  for (const box of [[0, 0, 0, 0], [0, 0, 612], ['a', 'b', 'c', 'd']]) doc.addPage([300, 200]).node.set(MEDIA, doc.context.obj(box));
  const cropped = doc.addPage([300, 200]);
  cropped.node.set(PDFName.of('CropBox'), doc.context.obj([5, 5, 5, 5]));
  cropped.node.set(PDFName.of('Rotate'), doc.context.obj(45));
  const bytes = await doc.save();
  const out = await savePDFWithAnnotationsPdfLib(new Blob([bytes]), {}, {}, null, { download: false, returnBytes: true });
  assert.deepEqual(await sizes(out?.bytes || out), ['612x792', '612x792', '612x792', '300x200']);
  const last = (await PDFDocument.load(out?.bytes || out)).getPage(3);
  assert.deepEqual([last.getCropBox().width, last.getCropBox().height, last.getRotation().angle], [300, 200, 0]);
});
