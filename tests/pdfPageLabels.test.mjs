// A PDF's own page names ("A-101") stay with their pages.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { readPageLabels, writePageLabels } from '../src/utils/pdfPageLabels.js';
import { mutatePdfPages } from '../src/utils/pdfPageMutation.js';
import { keepOnlyPages } from '../src/utils/exportPdfBytes.js';
import { deletePages, mergePdfs, organizePages } from '../src/tools/ops.js';

async function file(nums, pages = 5) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) pdf.addPage([100 + i, 200]);
  if (nums) pdf.catalog.set(PDFName.of('PageLabels'), pdf.context.obj(nums(pdf.context)));
  return pdf.save();
}
// i, ii, A-101, A-102, Back
const named = () => file(() => ({ Nums: [0, { S: 'r' }, 2, { S: 'D', P: PDFString.of('A-'), St: 101 }, 4, { P: PDFString.of('Back') }] }));
const names = async (bytes) => (readPageLabels(await PDFDocument.load(bytes)) || []).map((l) => `${l.prefix}${l.style ? `${l.style}${l.number}` : ''}`);

test('the names are read by range, in a list or a tree', async () => {
  assert.deepEqual(await names(await named()), ['r1', 'r2', 'A-D101', 'A-D102', 'Back']);
  const tree = await file((context) => ({ Kids: [context.register(context.obj({ Limits: [0, 0], Nums: [0, { S: 'D', St: 7 }] })), context.register(context.obj({ Limits: [3, 3], Nums: [3, { S: 'A' }] }))] }));
  assert.deepEqual(await names(tree), ['D7', 'D8', 'D9', 'A1', 'A2']);
  assert.deepEqual(await names(await file(null)), []);
});

test('a page that moves, goes, comes in or is doubled keeps its name, and so do the others', async () => {
  const after = async (operation) => names(await mutatePdfPages(await named(), operation));
  assert.deepEqual(await after({ type: 'move', from: 3, to: 1 }), ['A-D101', 'r1', 'r2', 'A-D102', 'Back']);
  assert.deepEqual(await after({ type: 'delete', page: 3 }), ['r1', 'r2', 'A-D102', 'Back']);
  assert.deepEqual(await after({ type: 'insert', afterPage: 3 }), ['r1', 'r2', 'A-D101', 'D4', 'A-D102', 'Back']);
  assert.deepEqual(await after({ type: 'duplicate', page: 3 }), ['r1', 'r2', 'A-D101', 'A-D101', 'A-D102', 'Back']);
  assert.deepEqual(await after({ type: 'rotate', page: 3, delta: 90 }), ['r1', 'r2', 'A-D101', 'A-D102', 'Back']);
  const without = await mutatePdfPages(await named(), { type: 'delete', page: 4 });
  assert.deepEqual(await names(await mutatePdfPages(without, { type: 'restore', afterPage: 3, entry: { src: 4 }, baseBytes: await named() })), ['r1', 'r2', 'A-D101', 'A-D102', 'Back']);
  const plain = await PDFDocument.load(await mutatePdfPages(await file(null), { type: 'move', from: 3, to: 1 }));
  assert.equal(plain.catalog.has(PDFName.of('PageLabels')), false);
});

test('chosen pages go out under their own names, and the free tools keep them', async () => {
  assert.deepEqual(await names(await keepOnlyPages(await named(), [2, 4])), ['r2', 'A-D102']);
  assert.deepEqual(await names(await deletePages(await named(), [0])), ['r2', 'A-D101', 'A-D102', 'Back']);
  assert.deepEqual(await names(await organizePages(await named(), [{ index: 3 }, { index: 0 }])), ['A-D102', 'r1']);
  assert.deepEqual(await names(await mergePdfs([await file(null, 2), await named()], ['a', 'b'])), ['D1', 'D2', 'r1', 'r2', 'A-D101', 'A-D102', 'Back']);
  const same = await PDFDocument.load(await named());
  writePageLabels(same, readPageLabels(same));
  assert.equal(same.catalog.lookup(PDFName.of('PageLabels')).lookup(PDFName.of('Nums')).size(), 6);
});
