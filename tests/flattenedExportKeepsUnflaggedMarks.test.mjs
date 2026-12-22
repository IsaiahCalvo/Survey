// #2601: many apps leave a mark's Print flag (/F bit 4) off. Print leaves such
// a mark off the paper, as Acrobat does, but Flattened export is a file and
// must show what the screen shows. It came out as a blank page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument, PDFDict, PDFName, PDFNumber } from 'pdf-lib';
import { importAnnotationsFromPdf } from '../src/utils/pdfAnnotationImporter.js';
import { savePDFWithFlattenedRegularAnnotationsForPrint } from '../src/utils/pdfAnnotationsPdfLib.js';

const fixture = readFileSync(new URL('../debug/fixtures/e2e/cloud-export-all-shapes.pdf', import.meta.url));

// The same six Clouds, with /F set on each.
async function cloudsWithFlag(flag) {
  const doc = await PDFDocument.load(fixture);
  const annots = doc.getPage(0).node.Annots();
  for (let i = 0; i < annots.size(); i += 1) {
    annots.lookup(i, PDFDict).set(PDFName.of('F'), PDFNumber.of(flag));
  }
  return doc.save();
}

// How many Clouds the saved page paints (each is one stamped form).
async function cloudsPainted(bytes, options) {
  const input = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const { annotationsByPage } = await importAnnotationsFromPdf(input, { rawPdfBytes: bytes });
  const { width, height } = (await PDFDocument.load(bytes)).getPage(0).getSize();
  const saved = await savePDFWithFlattenedRegularAnnotationsForPrint(
    { name: 'clouds.pdf', arrayBuffer: async () => bytes.slice().buffer },
    annotationsByPage,
    { 1: { width, height } },
    options,
  );
  await input.cleanup();
  const page = (await PDFDocument.load(saved)).getPage(0);
  assert.equal(page.node.Annots()?.size() ?? 0, 0, 'no live marks are left in a flattened file');
  const contents = page.node.Contents();
  const streams = typeof contents?.size === 'function'
    ? Array.from({ length: contents.size() }, (_, i) => contents.lookup(i)) : [contents].filter(Boolean);
  const paint = streams.map((s) => {
    try { return inflateSync(s.getContents()).toString('latin1'); } catch { return Buffer.from(s.getContents()).toString('latin1'); }
  }).join('\n');
  return (paint.match(/\/CloudAP\S* Do\b/g) || []).length;
}

const exported = { actionType: 'pdf-export-flattened' };

test('a flattened export keeps marks whose Print flag is off; Print still leaves them off', async () => {
  const bytes = await cloudsWithFlag(0);
  assert.equal(await cloudsPainted(bytes, exported), 6, 'every Cloud is painted into the file');
  assert.equal(await cloudsPainted(bytes, { actionType: 'test-print' }), 0, 'Print follows the flag, as Acrobat');
});

test('a hidden mark stays out of a flattened export', async () => {
  assert.equal(await cloudsPainted(await cloudsWithFlag(2), exported), 0);
});
