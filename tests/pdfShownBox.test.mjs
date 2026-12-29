import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, degrees } from 'pdf-lib';
import { shownPageBox, shownPageSize } from '../supabase/functions/_shared/suite/pdfShownBox.js';
import { applyWalkFloorPageOrder } from '../src/suite/walkthruHandoffRun.js';
import { mutatePdfPages } from '../src/utils/pdfPageMutation.js';

const pdfWith = async (boxes, turn = 0) => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  for (const [name, box] of Object.entries(boxes)) page.node.set(PDFName.of(name), doc.context.obj(box));
  if (turn) page.setRotation(degrees(turn));
  return doc;
};
const CUT = { MediaBox: [0, 0, 1000, 1000], CropBox: [200, 150, 812, 942] };
const sizes = async (bytes) => (await PDFDocument.load(bytes)).getPages().map((page) => {
  const { width, height } = shownPageSize(page);
  return [width, height];
});

test('a page box is read as pdf.js shows it', async () => {
  const box = async (boxes) => shownPageBox((await pdfWith(boxes)).getPage(0));
  assert.deepEqual(await box(CUT), { left: 200, bottom: 150, right: 812, top: 942, width: 612, height: 792 });
  // A crop box larger than the page, and corners back to front.
  assert.deepEqual(await box({ CropBox: [-100, -100, 900, 900] }), { left: 0, bottom: 0, right: 612, top: 792, width: 612, height: 792 });
  assert.deepEqual(await box({ MediaBox: [612, 792, 0, 0] }), { left: 0, bottom: 0, right: 612, top: 792, width: 612, height: 792 });
  // A crop box off the page shows the whole page.
  assert.equal((await box({ CropBox: [5000, 5000, 6000, 6000] })).width, 612);
});

test('a blank page takes the size its neighbour shows: cut, turned, back to front', async () => {
  for (const [boxes, turn, size] of [[CUT, 0, [612, 792]], [CUT, 90, [792, 612]], [{ MediaBox: [612, 792, 0, 0] }, 0, [612, 792]]]) {
    const pdf = await (await pdfWith(boxes, turn)).save();
    const added = await mutatePdfPages(pdf, { type: 'insert', afterPage: 1 });
    assert.deepEqual(await sizes(added), [size, size]);

    const floorId = '11111111-1111-4111-8111-111111111111';
    const assetId = '22222222-2222-4222-8222-222222222222';
    const sent = await applyWalkFloorPageOrder({
      blob: new Blob([pdf]), floorId, assetId, nodes: [], pageLocations: [],
      pageOrder: [{ floorId, assetId, pageIndex: 0 }, { floorId, assetId, pageIndex: 1_000_001, sourcePageIndex: 0, blank: true }],
    });
    assert.deepEqual(await sizes(await sent.blob.arrayBuffer()), [size, size]);
  }
});
