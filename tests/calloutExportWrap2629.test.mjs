// Survey #2629: a callout whose text wraps on screen exported as one line cut
// mid-word ("Chain-1214 call"), and the flattened PDF lost the rest for good.
// The export now lays the text out the way the screen does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  savePDFWithAnnotationsPdfLib,
  savePDFWithFlattenedRegularAnnotationsForPrint,
} from '../src/utils/pdfAnnotationsPdfLib.js';

const PAGE = { width: 612, height: 792 };
async function makePdfFile() {
  const doc = await PDFDocument.create();
  doc.addPage([PAGE.width, PAGE.height]);
  const bytes = await doc.save();
  return { name: 'source.pdf', async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); } };
}

// Grok's callouts: about 135 x 45 pt, the default 14 pt text, grown on screen
// to hold their wrapped lines.
const callout = (id, text, heightPt) => ({
  id,
  pageNumber: 1,
  arrowTip: { x: 100 / PAGE.width, y: 100 / PAGE.height },
  knee: { x: 160 / PAGE.width, y: 160 / PAGE.height },
  textBoxPosition: { x: 220 / PAGE.width, y: 200 / PAGE.height },
  textBoxWidth: 135 / PAGE.width,
  textBoxHeight: heightPt / PAGE.height,
  text,
  style: { fontColor: '#1e293b', fontSize: 14, fontFamily: 'Arial' },
});

async function pageText(bytes) {
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(bytes), disableWorker: true }).promise;
  const page = await doc.getPage(1);
  const content = await page.getTextContent();
  return content.items.map((item) => item.str).join(' ').replace(/\s+/g, ' ');
}

for (const [text, height] of [
  ['Chain-1214 callout', 45],
  ['Chain-1214 second callout with more words', 52],
]) {
  test(`flattened export keeps every word of "${text}"`, async () => {
    const bytes = await savePDFWithFlattenedRegularAnnotationsForPrint(await makePdfFile(), {}, { 1: PAGE }, {
      returnBytes: true,
      callouts: [callout('c1', text, height)],
    });
    const drawn = (await pageText(bytes)).replace(/ /g, '');
    assert.equal(drawn, text.replace(/ /g, ''), `drew: ${drawn}`);
  });
}

test('annotated export\'s callout appearance holds the whole text too', async () => {
  const text = 'Chain-1214 second callout with more words';
  const bytes = await savePDFWithAnnotationsPdfLib(await makePdfFile(), {}, { 1: PAGE }, null, {
    returnBytes: true,
    callouts: [callout('c2', text, 52)],
  });
  // pdf.js reads the appearance stream's text with the page's own text.
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(bytes), disableWorker: true }).promise;
  const page = await doc.getPage(1);
  const ops = await page.getOperatorList({ annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS });
  const shown = [];
  ops.fnArray.forEach((fn, i) => {
    if (fn === pdfjsLib.OPS.showText) shown.push(ops.argsArray[i][0].map((g) => g?.unicode || '').join(''));
  });
  assert.equal(shown.join('').replace(/ /g, ''), text.replace(/ /g, ''));
});
