// KAL-1052: the PDF tools work on the part of a page people see, whatever
// order the file gives the box's corners in and however large it says it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName } from 'pdf-lib';
import { visualSize } from '../src/tools/impose.js';
import { cropPdf, visualFrame } from '../src/tools/ops.js';
import { pageFrame } from '../src/tools/ocr.js';
import { pageReflectionMatrix } from '../src/utils/pdfPagePresentation.js';

async function pageWith(crop) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  page.drawText('A');
  page.node.set(PDFName.of('CropBox'), doc.context.obj(crop));
  return { doc, page };
}
const MIRROR = { mirrorH: true, mirrorV: false };

test('corners back to front read as the page they show', async () => {
  const { doc, page } = await pageWith([500, 700, 100, 200]);
  const { width, height, box } = visualSize(page);
  assert.deepEqual([width, height, box.x, box.y], [400, 500, 100, 200]);
  assert.deepEqual(visualFrame(page).toPage(0, 0), { x: 100, y: 200 });
  assert.deepEqual(pageFrame(page).width, 400);
  assert.equal(pageReflectionMatrix(page, MIRROR)[4], 600);
  const cut = (await PDFDocument.load(await cropPdf(await doc.save(), { trim: 10 }))).getPage(0).getCropBox();
  assert.deepEqual(cut, { x: 110, y: 210, width: 380, height: 480 });
});

test('a crop box larger than the page stops at the page', async () => {
  const { doc, page } = await pageWith([-100, -100, 900, 700]);
  const { width, height } = visualSize(page);
  assert.deepEqual([width, height], [600, 700]);
  assert.equal(pageReflectionMatrix(page, MIRROR)[4], 600, 'mirrored about the middle of what shows');
  const cut = (await PDFDocument.load(await cropPdf(await doc.save(), { trim: 10 }))).getPage(0).getCropBox();
  assert.deepEqual(cut, { x: 10, y: 10, width: 580, height: 680 });
});
