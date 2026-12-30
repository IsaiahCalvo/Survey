import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdfLib from 'pdf-lib';
import { dropLinksAway, keepOwnPictures } from '../supabase/functions/_shared/suite/pdfOwnPictures.js';
import { sameDrawing } from '../src/suite/jobSheets.js';

const { PDFDict, PDFDocument, PDFName, PDFRawStream } = pdfLib;

/** Three Sheets as Plot printed them: every font on every page, and links from the first to the others. */
async function set(third = 'Sheet 2') {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const fonts = [];
  for (const name of ['Helvetica', 'Courier', 'Times-Roman']) fonts.push(await doc.embedFont(name));
  const pages = [0, 1, 2].map(() => doc.addPage([612, 396]));
  pages.forEach((page, i) => {
    page.drawText(i === 2 ? third : `Sheet ${i}`, { font: fonts[i] });
    fonts.forEach((font, at) => page.node.setFontDictionary(PDFName.of(`Spare${at}`), font.ref));
  });
  const link = (more) => doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], ...more }));
  pages[0].node.set(PDFName.of('Annots'), doc.context.obj([
    link({ Dest: [pages[1].ref, 'Fit'] }),
    link({ A: { S: 'GoTo', D: [pages[2].ref, 'Fit'] } }),
    link({ Dest: [pages[0].ref, 'Fit'] }),
    link({ A: { S: 'URI', URI: 'https://example.com' } }),
  ]));
  return PDFDocument.load(await doc.save());
}

async function out(doc, indices, clean) {
  const kept = indices.map((index) => doc.getPage(index));
  if (clean) for (const page of kept) { keepOwnPictures(pdfLib, doc, page); dropLinksAway(pdfLib, doc, page, kept); }
  const to = await PDFDocument.create({ updateMetadata: false });
  for (const page of await to.copyPages(doc, indices)) to.addPage(page);
  return to.save();
}
const drawings = (doc) => doc.context.enumerateIndirectObjects().filter(([, one]) => one instanceof PDFRawStream && !one.dict.has(PDFName.of('Type'))).length;

test('a page taken out leaves the pages it links to and the fonts it does not use', async () => {
  assert.equal(drawings(await PDFDocument.load(await out(await set(), [0], false))), 3);
  const alone = await PDFDocument.load(await out(await set(), [0], true));
  assert.equal(drawings(alone), 1);
  assert.equal(alone.getPage(0).node.Annots().size(), 2);
  assert.equal(alone.getPage(0).node.Resources().lookup(PDFName.of('Font'), PDFDict).keys().length, 1);
  // A link to a page that comes along stays.
  const two = await PDFDocument.load(await out(await set(), [0, 1], true));
  assert.equal(two.getPage(0).node.Annots().size(), 3);
});

test('a Sheet is the same drawing whether its file carried the linked Sheets or not, and when one of those changed', async () => {
  const before = await out(await set(), [0], false);
  assert.equal(await sameDrawing(before, await out(await set(), [0], true)), true);
  assert.equal(await sameDrawing(before, await out(await set('Sheet 2, moved'), [0], false)), true);
  assert.equal(await sameDrawing(await out(await set(), [2], true), await out(await set('Sheet 2, moved'), [2], true)), false);
});
