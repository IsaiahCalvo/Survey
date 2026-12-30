// Two drawings of one walk can be the very same PDF: a copied page, or the plan every floor has (KAL-1055).
// A Project keeps one document for the same bytes, so the second used to land on the first, devices and all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';
import { WALK_DEVICES_META } from '../src/suite/walkthruHandoff.js';
import { bytesTaken, deviceHomes, openWalkSheets } from '../src/suite/walkSheets.js';

const template = { id: 't1', modules: [{ id: 'm1', name: 'Install', categories: [{ id: 'c-cam', name: 'Camera', checklist: [] }] }] };
const plan = await (async () => {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([600, 400]).drawRectangle({ x: 20, y: 20, width: 100, height: 50 });
  return new Blob([await doc.save()], { type: 'application/pdf' });
})();
const node = (id, x) => ({ id, suite_device_id: id, node_type_id: 'cam', title: id, page_index: 0, x_pct: x, y_pct: 0.5 });
const floor = (id, nodes) => ({ id, name: `Floor ${id}`, asset: { storage_path: `${id}.pdf`, format: 'pdf' }, nodes });
const walk = (...floors) => ({ walk: { id: 'w1', name: 'Hotel' }, floors, nodeTypes: [{ id: 'cam', name: 'Camera' }] });

/** A Project that keeps one document for the same bytes, as Survey's upload does. */
function project({ withPlace = true } = {}) {
  const docs = new Map();
  let n = 0;
  const files = () => [...docs.values()].map((doc) => ({ ...doc, walkDevices: doc.meta[WALK_DEVICES_META] || null, plotJob: null }));
  return {
    docs,
    /** name -> the Tags on it */
    get seen() { return Object.fromEntries([...docs.values()].map((doc) => [doc.name, Object.values(doc.markers).map((marker) => marker.name).sort()])); },
    send: (sent) => sendWalkToProject({
      supabase: null, walk: sent, template, moduleId: 'm1', categoryFor: { cam: 'c-cam' }, keepWaiting: true,
      homes: deviceHomes(files(), 'w1'), taken: bytesTaken(files(), sent),
      place: withPlace ? openWalkSheets({ files: files(), readFile: async (path) => docs.get(path).blob }) : null,
      download: async () => ({ data: plan, error: null }),
      addPdfToProject: async (file, name, _floor, replaced) => {
        const content_sha256 = createHash('sha256').update(new Uint8Array(await file.arrayBuffer())).digest('hex');
        const same = [...docs.values()].find((doc) => doc.content_sha256 === content_sha256);
        if (same) return same;
        const id = replaced?.id || `doc-${n += 1}`;
        docs.set(id, { markers: {}, meta: {}, ...docs.get(id), id, name, file_path: id, blob: file, content_sha256 });
        return docs.get(id);
      },
      pageSizes: async () => () => ({ width: 600, height: 400, rotation: 0 }),
      openDoc: async (id) => {
        const doc = docs.get(id);
        return { getSurveyMarkers: () => doc.markers, applySurveyMarkers: (next) => { doc.markers = next; }, getMeta: (key) => doc.meta[key] ?? null, setMeta: (key, value) => { doc.meta[key] = value; } };
      },
      newId: () => `id-${n += 1}`,
    }),
  };
}
const both = { 'Hotel - Floor 1.pdf': ['C-1'], 'Hotel - Floor 2.pdf': ['C-2'] };

for (const withPlace of [true, false]) {
  test(`two floors with the same plan are two drawings, each with its own devices${withPlace ? '' : ' (an import by an agent)'}`, async () => {
    const p = project({ withPlace });
    const sent = walk(floor('1', [node('C-1', 0.3)]), floor('2', [node('C-2', 0.3)]));
    await p.send(sent);
    assert.deepEqual(p.seen, both);
    await p.send(sent);
    assert.deepEqual(p.seen, both, 'sent again, nothing doubles');
    for (const { blob } of p.docs.values()) assert.equal((await PDFDocument.load(await blob.arrayBuffer())).getPageCount(), 1);
  });
}

test('a floor added later with the plan of the first does not land on it, also when it is listed first', async () => {
  const p = project();
  await p.send(walk(floor('1', [node('C-1', 0.3)]), floor('3', [])));
  await p.send(walk(floor('2', [node('C-2', 0.3)]), floor('1', [node('C-1', 0.3)]), floor('3', [])));
  assert.deepEqual(p.seen, { ...both, 'Hotel - Floor 3.pdf': [] });
});

test('a plan somebody already added to the Project by hand is still used', async () => {
  const p = project();
  p.docs.set('own', { id: 'own', name: 'Typical floor.pdf', file_path: 'own', blob: plan, markers: {}, meta: {}, content_sha256: createHash('sha256').update(new Uint8Array(await plan.arrayBuffer())).digest('hex') });
  await p.send(walk(floor('1', [node('C-1', 0.3)]), floor('2', [node('C-2', 0.3)])));
  assert.deepEqual(p.seen, { 'Typical floor.pdf': ['C-1'], 'Hotel - Floor 2.pdf': ['C-2'] });
});

test('a floor with no devices that got another name is still the drawing it was', async () => {
  const p = project();
  await p.send(walk(floor('1', []), floor('2', [node('C-2', 0.3)])));
  await p.send(walk({ ...floor('1', []), name: 'Lobby' }, floor('2', [node('C-2', 0.3)])));
  assert.deepEqual(p.seen, { 'Hotel - Floor 1.pdf': [], 'Hotel - Floor 2.pdf': ['C-2'] });
});
