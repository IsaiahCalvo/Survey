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
