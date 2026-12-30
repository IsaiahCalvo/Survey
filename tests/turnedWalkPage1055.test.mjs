// The walker turns a page in Walkthru and sends the walk again. It is the same drawing, so it stays as it lies in
// Survey: the turn alone would leave the marks and markers already on it where they were on the page before (KAL-1055).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument, degrees, rgb } from 'pdf-lib';
import { openWalkSheets } from '../src/suite/walkSheets.js';

const pdf = async (turn = 0, { size = [300, 200], at = 20 } = {}) => {
  const doc = await PDFDocument.create();
  const page = doc.addPage(size);
  page.drawRectangle({ x: at, y: 20, width: 40, height: 30, color: rgb(0, 0, 0) });
  page.setRotation(degrees(turn));
  return new Blob([await doc.save()], { type: 'application/pdf' });
};
const HERE = { id: 'f1', name: 'Walk - Level 1.pdf', file_path: 'f1', plotJob: null, walkDevices: {}, markers: { x: { suiteId: 'cam', pageNumber: 1, suiteWalkBaseline: { from: 'n1' } } } };
const bring = async (here, sent) => {
  const place = openWalkSheets({ files: [HERE], readFile: async () => here });
  const [part, ...rest] = await place({ floor: { id: 'fl', name: 'Level 1' }, name: HERE.name, blob: sent, nodes: [{ id: 'n1', suite_device_id: 'cam', page_index: 0 }], pageLocations: [] });
  const page = (await PDFDocument.load(await part.blob.arrayBuffer())).getPage(0);
  return { parts: 1 + rest.length, on: part.document?.id, same: Boolean(part.same), turn: page.getRotation().angle };
};

test('a page the walker only turned is the drawing already here', async () => {
  for (const [here, sent] of [[0, 90], [90, 0], [270, 180]]) {
    assert.deepEqual(await bring(await pdf(here), await pdf(sent)), { parts: 1, on: 'f1', same: true, turn: here });
  }
});

test('a drawing that changed as well comes in lying the way it does here', async () => {
  assert.deepEqual(await bring(await pdf(0), await pdf(90, { at: 150 })), { parts: 1, on: 'f1', same: false, turn: 0 });
});

test('a page of another size keeps the turn it has', async () => {
  assert.deepEqual(await bring(await pdf(0), await pdf(90, { size: [400, 200] })), { parts: 1, on: 'f1', same: false, turn: 90 });
});
