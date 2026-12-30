import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib';
import * as pdfLib from 'pdf-lib';
import { keepLayers, noteLayers } from '../supabase/functions/_shared/suite/pdfOwnPictures.js';
import { applyWalkFloorPageOrder } from '../supabase/functions/_shared/suite/walkthruHandoffRun.js';
import { pdfPageFile } from '../src/home/splitPdfPages.js';
import { mutatePdfPages } from '../src/utils/pdfPageMutation.js';
import { copyReadablePages } from '../src/tools/repair.js';

/** Two plans whose Furniture layer the architect switched off and whose Data layer is on. */
async function plans({ baseOff = false } = {}) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const layer = (name) => doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of(name) }));
  const [furniture, data] = [layer('Furniture'), layer('Data')];
  for (let i = 0; i < 2; i += 1) {
    const page = doc.addPage([400, 300]);
    page.drawText(`Plan ${i + 1}`, { x: 20, y: 20 });
    page.node.Resources().set(PDFName.of('Properties'), doc.context.obj({ MC0: furniture, MC1: data }));
  }
  const view = baseOff ? { BaseState: 'OFF', ON: [data] } : { OFF: [furniture] };
  doc.catalog.set(PDFName.of('OCProperties'), doc.context.obj({ OCGs: [furniture, data], D: view }));
  return doc.save();
}

/** For each page, the names of the layers a reader starts hidden. A layer the file does not list always shows. */
async function hiddenOn(bytes) {
  const doc = await PDFDocument.load(bytes);
  const list = doc.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict);
  const view = list?.lookupMaybe(PDFName.of('D'), PDFDict);
  const refs = (owner, key) => (owner?.lookupMaybe(PDFName.of(key), PDFArray)?.asArray() ?? []).map(String);
  const known = refs(list, 'OCGs');
  assert.equal(new Set(known).size, known.length);
  assert.equal(doc.context.enumerateIndirectObjects().some(([, one]) => one instanceof PDFDict && one.has(PDFName.of('KalVoeLayer'))), false);
  const startOff = view?.get(PDFName.of('BaseState')) === PDFName.of('OFF');
  const off = known.filter((ref) => (startOff ? !refs(view, 'ON').includes(ref) : refs(view, 'OFF').includes(ref)));
  return doc.getPages().map((page) => page.node.Resources().lookup(PDFName.of('Properties'), PDFDict).values()
    .filter((ref) => off.includes(String(ref))).map((ref) => doc.context.lookup(ref, PDFDict).get(PDFName.of('Name')).decodeText()));
}
const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());

test('the layers an architect switched off stay off in a page cut out, put in another order, copied or repaired', async () => {
  for (const baseOff of [false, true]) {
    const file = await plans({ baseOff });
    assert.deepEqual(await hiddenOn(file), [['Furniture'], ['Furniture']]);

    const alone = await pdfPageFile(new File([file], 'set.pdf'), 2, 'page 2.pdf');
    assert.deepEqual(await hiddenOn(await bytesOf(alone)), [['Furniture']]);

    const pageOrder = [{ floorId: 'f', assetId: 'a', pageIndex: 1 }, { floorId: 'f', assetId: 'a', pageIndex: 0 }];
    const turned = await applyWalkFloorPageOrder({ blob: new Blob([file]), floorId: 'f', assetId: 'a', pageOrder });
    assert.deepEqual(await hiddenOn(await bytesOf(turned.blob)), [['Furniture'], ['Furniture']]);

    const copied = await mutatePdfPages(file, { type: 'duplicate', page: 1 });
    assert.deepEqual(await hiddenOn(copied), [['Furniture'], ['Furniture'], ['Furniture']]);

    assert.deepEqual(await hiddenOn((await copyReadablePages(file)).bytes), [['Furniture'], ['Furniture']]);
  }
});

test('pages of several files keep each file\'s own layers, and a file with none gets no list', async () => {
  const out = await PDFDocument.create();
  for (const baseOff of [false, true]) {
    const from = await PDFDocument.load(await plans({ baseOff }));
    noteLayers(pdfLib, from);
    for (const page of await out.copyPages(from, [0])) out.addPage(page);
  }
  keepLayers(pdfLib, out);
  assert.deepEqual(await hiddenOn(await out.save()), [['Furniture'], ['Furniture']]);

  const plain = await PDFDocument.create();
  plain.addPage();
  noteLayers(pdfLib, plain);
  keepLayers(pdfLib, plain);
  assert.equal(plain.catalog.has(PDFName.of('OCProperties')), false);
});
