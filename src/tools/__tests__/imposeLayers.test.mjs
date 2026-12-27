import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName } from 'pdf-lib';
import { bookletPdf, nUpPdf, resizePdf } from '../impose.js';

const N = PDFName.of;
test('a layer its maker switched off stays off on new sheets', async () => {
  const doc = await PDFDocument.create();
  const { context } = doc;
  const [on, off] = ['Shown', 'Hidden'].map((name) => context.register(context.obj({ Type: 'OCG', Name: name })));
  const page = doc.addPage([200, 200]);
  page.drawText('words');
  page.node.normalizedEntries().Resources.set(N('Properties'), context.obj({ A: on, B: off }));
  doc.catalog.set(N('OCProperties'), context.obj({ OCGs: [on, off], D: { OFF: [off] } }));
  const bytes = await doc.save();
  for (const make of [resizePdf, nUpPdf, bookletPdf]) {
    const out = await PDFDocument.load(await make(bytes, {}));
    const list = out.catalog.lookup(N('OCProperties'));
    assert.equal(list.lookup(N('OCGs')).size(), 2);
    const hidden = list.lookup(N('D')).lookup(N('OFF')).asArray().map((ref) => String(out.context.lookup(ref).get(N('Name'))));
    assert.deepEqual(hidden, ['/Hidden']);
  }
});
