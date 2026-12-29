// A set can keep one list of pictures for all its pages. A page taken out of
// it goes out with the pictures it draws, and no scan of a page left out.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdfLib from 'pdf-lib';
import { keepOnlyPages } from '../src/utils/exportPdfBytes.js';
import { pdfPageFile } from '../src/home/splitPdfPages.js';
import { readPlotJobDrawing } from '../src/suite/plotJobPdfs.js';
import { sameDrawing } from '../src/suite/jobSheets.js';
import { copyReadablePages } from '../src/tools/repair.js';
import { applyWalkFloorPageOrder } from '../supabase/functions/_shared/suite/walkthruHandoffRun.js';

const { PDFDocument, PDFName, PDFRawStream } = pdfLib;
const PAGES = 4;

// Page n draws only /Scan n; every page points to one list of all the scans.
async function scannedSet({ throughTree = false } = {}) {
  const doc = await PDFDocument.create();
  const list = {};
  for (let n = 1; n <= PAGES; n += 1) {
    const mark = new TextEncoder().encode(`SCAN-OF-PAGE-${n};`);
    const bytes = new Uint8Array(3 * 100 * 100).map((_, i) => mark[i % mark.length]);
    list[`Scan${n}`] = doc.context.register(PDFRawStream.of(doc.context.obj({
      Type: 'XObject', Subtype: 'Image', Width: 100, Height: 100, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Length: bytes.length,
    }), bytes));
  }
  const shared = doc.context.register(doc.context.obj({ XObject: list }));
  for (let n = 1; n <= PAGES; n += 1) {
    const page = doc.addPage([400, 300]);
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(`q 400 0 0 300 0 0 cm /Scan${n} Do Q`)));
    if (throughTree) page.node.delete(PDFName.of('Resources'));
    else page.node.set(PDFName.of('Resources'), shared);
  }
  if (throughTree) doc.catalog.Pages().set(PDFName.of('Resources'), shared);
  return doc.save({ useObjectStreams: false });
}
const scansIn = (bytes) => {
  const text = Buffer.from(bytes).toString('latin1');
  return Array.from({ length: PAGES }, (_, i) => text.split(`stream\nSCAN-OF-PAGE-${i + 1};`).length - 1);
};

for (const throughTree of [false, true]) {
  const how = throughTree ? 'through the page tree' : 'page by page';
  test(`an export of some pages leaves the other scans out (${how})`, async () => {
    const set = await scannedSet({ throughTree });
    assert.deepEqual(scansIn(set), [1, 1, 1, 1]);
    assert.deepEqual(scansIn(await keepOnlyPages(set, [2, 4])), [0, 1, 0, 1]);
  });
  test(`one document a page carries its own scan alone (${how})`, async () => {
    const file = new File([await scannedSet({ throughTree })], 'set.pdf');
    const third = await pdfPageFile(file, 3, 'three.pdf');
    assert.deepEqual(scansIn(await third.arrayBuffer()), [0, 0, 1, 0]);
  });
}

test('a Plot job brings the scans of the pages it uses', async () => {
  const bytesBase64 = Buffer.from(await scannedSet()).toString('base64');
  const job = { kind: 'plot.plt', version: 2, sheets: [1, 3].map((page) => ({ viewport: { underlay: { source: { kind: 'pdf', page, bytesBase64, fileName: 'set.pdf' } } } })) };
  const { files } = await readPlotJobDrawing(new TextEncoder().encode(JSON.stringify(job)), 'job.plt');
  assert.deepEqual(scansIn(await files[0].arrayBuffer()), [1, 0, 1, 0]);
});

test('the same page still counts as the same drawing, and another one does not', async () => {
  const set = await scannedSet();
  const source = await PDFDocument.load(set);
  const asBefore = async (index) => {
    const out = await PDFDocument.create();
    out.addPage((await out.copyPages(source, [index]))[0]);
    return out.save();
  };
  const now = new Uint8Array(await (await pdfPageFile(new File([set], 'set.pdf'), 2, 'two.pdf')).arrayBuffer());
  assert.equal(await sameDrawing(await asBefore(1), now), true);
  assert.equal(await sameDrawing(await asBefore(2), now), false);
});

test('a page whose drawing reads the list of its page stays as it is', async () => {
  const doc = await PDFDocument.load(await scannedSet());
  const page = doc.getPage(0);
  const pictures = page.node.Resources().lookup(PDFName.of('XObject'));
  pictures.set(PDFName.of('Plan'), doc.context.register(doc.context.stream('/Scan2 Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9] })));
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream('/Plan Do')));
  assert.deepEqual(scansIn(await keepOnlyPages(await doc.save({ useObjectStreams: false }), [1])), [1, 1, 1, 1]);
});

test('a repaired copy keeps a shared scan once', async () => {
  const { bytes, pages } = await copyReadablePages(await scannedSet());
  assert.equal(pages, PAGES);
  assert.deepEqual(scansIn(bytes), [1, 1, 1, 1]);
});

test('a walk with a hidden page sends the pictures of its other pages, once each', async () => {
  const blob = new Blob([await scannedSet()], { type: 'application/pdf' });
  const pageOrder = [
    { floorId: 'f', pageIndex: 0 }, { floorId: 'f', pageIndex: 1, hidden: true },
    { floorId: 'f', pageIndex: 2 }, { floorId: 'f', pageIndex: 3 }, { floorId: 'f', pageIndex: 4, sourcePageIndex: 2 },
  ];
  const { blob: sent } = await applyWalkFloorPageOrder({ blob, floorId: 'f', pageOrder });
  const bytes = await sent.arrayBuffer();
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 4);
  assert.deepEqual(scansIn(bytes), [1, 0, 2, 1], 'page 3 is in twice, as a copy of its own');
});
