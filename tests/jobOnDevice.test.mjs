// KAL-1074: a job file opens with no account. Its drawing becomes a file on this
// device with its devices on it, and a copy of a file still here adds nothing twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { putJobOnDevice } from '../src/suite/jobOnDevice.js';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';
import { arrivalWords } from '../src/suite/suiteArrival.js';

const OWN = 'device-11111111-1111-4111-8111-111111111111';
async function setup({ source = 'Survey', keeps = true, here = false, photos = [] } = {}) {
  const pdf = await PDFDocument.create();
  pdf.addPage([400, 600]);
  const bytes = await pdf.save();
  const kept = new Map(here ? [[OWN, { id: OWN, name: 'Maple.pdf', bytes }]] : []);
  const stored = new Map();
  const walk = {
    source, walk: { id: 'w', name: 'Maple' }, nodeTypes: [{ id: 'cam', name: 'Camera' }], photos,
    floors: [{
      id: `pages/${OWN}.pdf`, name: 'Maple', asset: { storage_path: `pages/${OWN}.pdf`, format: 'pdf' },
      nodes: [{ id: 'd1', suite_device_id: 'd1', node_type_id: 'cam', title: 'C-1', page_index: 0, x_pct: 0.5, y_pct: 0.5 }],
    }],
    download: async () => ({ data: new Blob([bytes]), error: null }),
  };
  const open = () => putJobOnDevice({
    walk, noRoom: 'No room on this device.', newId: () => 'new',
    steps: { sendWalkToProject, pageSizes: async () => () => ({ width: 400, height: 600, rotation: 0 }) },
    device: {
      list: async () => [...kept.values()].map(({ id, name }) => ({ id, name })),
      read: async (id) => kept.get(id) || null,
      keep: async (file) => {
        if (!keeps) return null;
        const row = { id: `device-${kept.size}`, name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
        kept.set(row.id, row);
        return row;
      },
      openDoc: async (id) => ({ getSurveyMarkers: () => stored.get(id) || {}, applySurveyMarkers: (next) => { stored.set(id, next); }, destroy() {} }),
    },
  });
  return { open, kept, stored };
}

test('on a fresh device the drawing is kept, with its device on it', async () => {
  const { open, kept, stored } = await setup();
  const result = await open();
  assert.equal(kept.size, 1);
  assert.deepEqual([result.drawings, result.documents[0].documentId, result.alreadyHere], [1, 'device-0', []]);
  assert.deepEqual(Object.values(stored.get('device-0')).map((marker) => marker.suiteId), ['d1']);
});

test('a copy of a file still on this device goes back to that file', async () => {
  const { open, kept, stored } = await setup({ here: true });
  const result = await open();
  assert.deepEqual([...kept.keys()], [OWN]);
  assert.deepEqual([result.drawings, result.alreadyHere], [0, ['Maple.pdf']]);
  await open();
  assert.equal(Object.keys(stored.get(OWN)).length, 1);
});

test('a device with no room says so, and photos are said to need an account', async () => {
  const full = await setup({ keeps: false });
  await assert.rejects(full.open(), /No room on this device\./);
  const { open } = await setup({ source: 'Walkthru', photos: [{ id: 'p1' }, { id: 'p2' }] });
  const words = arrivalWords(await open());
  assert.match(words.text, /2 photos need an account\. Sign in and open the file again to add them\.$/);
  assert.equal(words.tone, 'warn');
});
