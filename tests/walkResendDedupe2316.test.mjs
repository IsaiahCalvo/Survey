// #2316: sending the same walk again must reuse its document. When the walk
// has a page change, applyWalkFloorPageOrder rebuilds the floor's PDF; the
// rebuild must give the same bytes every time (no creation or change dates),
// or the content_sha256 dedupe misses and a "(2)" copy is made.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { applyWalkFloorPageOrder } from '../src/suite/walkthruHandoffRun.js';

const FLOOR_ID = '11111111-1111-4111-8111-111111111111';

async function twoPagePdfBlob() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([600, 800]);
  doc.addPage([700, 800]);
  return new Blob([await doc.save()], { type: 'application/pdf' });
}

async function shaOfSend(pageOrder, nowMs) {
  mock.timers.enable({ apis: ['Date'], now: nowMs });
  try {
    const { blob } = await applyWalkFloorPageOrder({ blob: await twoPagePdfBlob(), floorId: FLOOR_ID, pageOrder });
    return createHash('sha256').update(new Uint8Array(await blob.arrayBuffer())).digest('hex');
  } finally {
    mock.timers.reset();
  }
}

const CHANGES = {
  'pages swapped': [
    { floorId: FLOOR_ID, pageIndex: 1, sourcePageIndex: 1 },
    { floorId: FLOOR_ID, pageIndex: 0, sourcePageIndex: 0 },
  ],
  'page 2 hidden': [
    { floorId: FLOOR_ID, pageIndex: 0 },
    { floorId: FLOOR_ID, pageIndex: 1, hidden: true },
  ],
  'page 1 turned': [
    { floorId: FLOOR_ID, pageIndex: 0, rotation: 90 },
    { floorId: FLOOR_ID, pageIndex: 1 },
  ],
  'blank page added': [
    { floorId: FLOOR_ID, pageIndex: 0 },
    { floorId: FLOOR_ID, pageIndex: 1 },
    { floorId: FLOOR_ID, pageIndex: 2, blank: true },
  ],
};

for (const [name, pageOrder] of Object.entries(CHANGES)) {
  test(`${name}: two sends on different days give the same PDF bytes`, async () => {
    const first = await shaOfSend(pageOrder, Date.UTC(2026, 11, 1, 9, 0, 0));
    const again = await shaOfSend(pageOrder, Date.UTC(2026, 11, 8, 17, 30, 5));
    assert.equal(again, first);
  });
}

test('the rebuilt PDF carries no creation or change date', async () => {
  const { blob } = await applyWalkFloorPageOrder({ blob: await twoPagePdfBlob(), floorId: FLOOR_ID, pageOrder: CHANGES['pages swapped'] });
  const doc = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()), { updateMetadata: false });
  assert.equal(doc.getCreationDate(), undefined);
  assert.equal(doc.getModificationDate(), undefined);
  assert.equal(doc.getPageCount(), 2);
  assert.equal(doc.getPage(0).getWidth(), 700);
});
