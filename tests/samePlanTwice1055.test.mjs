// Two drawings of one walk can be the very same PDF: a copied page, or the plan every floor has (KAL-1055).
// A Project keeps one document for the same bytes, so the second used to land on the first, devices and all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';
import { WALK_DEVICES_META } from '../src/suite/walkthruHandoff.js';
import { pdfPageDrawings } from '../src/suite/jobSheets.js';
import { bytesTaken, deviceHomes, openWalkSheets } from '../src/suite/walkSheets.js';

const template = { id: 't1', modules: [{ id: 'm1', name: 'Install', categories: [{ id: 'c-cam', name: 'Camera', checklist: [] }] }] };
const plan = await (async () => {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([600, 400]).drawRectangle({ x: 20, y: 20, width: 100, height: 50 });
  return new Blob([await doc.save()], { type: 'application/pdf' });
})();
/** A PDF with one page for each number, each with its own drawing. */
const set = async (...pages) => {
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (const x of pages) doc.addPage([600, 400]).drawRectangle({ x, y: 20, width: 100, height: 50 });
  return new Blob([await doc.save()], { type: 'application/pdf' });
};
const pdfs = new Map();
const node = (id, x, page = 0) => ({ id, suite_device_id: id, node_type_id: 'cam', title: id, page_index: page, x_pct: x, y_pct: 0.5 });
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
    send: (sent, more = {}) => sendWalkToProject({
      supabase: null, walk: sent, template, moduleId: 'm1', categoryFor: { cam: 'c-cam' }, keepWaiting: true,
      homes: deviceHomes(files(), 'w1'), taken: bytesTaken(files(), sent),
      place: withPlace ? openWalkSheets({ files: files(), readFile: async (path) => docs.get(path).blob }) : null,
      download: async (path) => ({ data: pdfs.get(path) || plan, error: null }),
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
      newId: () => `id-${n += 1}`, ...more,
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

test('a mark the walk leaves to the sheet Plot owns is still on the list of what the walk has', async () => {
  const p = project();
  const mark = { mark: { id: 'red-1', shape: 'line' }, pageNumber: 1 };
  const sent = walk({ ...floor('1', [node('C-1', 0.3)]), markups: [mark] });
  const result = await p.send(sent, { place: ({ name, blob, nodes, pageLocations }) => [{ name, blob, nodes, pageLocations, markups: [] }] });
  assert.deepEqual(result.markIds, ['red-1']);
});

/** Each file, by name: its pages, what each draws, and the Tags on it. `known` is every drawing the test made. */
async function pagesOf(p, known) {
  const prints = new Map(await Promise.all(known.map(async (x) => [(await pdfPageDrawings(new Uint8Array(await (await set(x)).arrayBuffer())))[0], x])));
  return Promise.all([...p.docs.values()].map(async ({ name, blob, markers }) => [
    name,
    (await pdfPageDrawings(new Uint8Array(await blob.arrayBuffer()))).map((print, index) => [prints.get(print), ...Object.values(markers).filter(({ pageNumber }) => pageNumber === index + 1).map((marker) => marker.name).sort()]),
  ]));
}
const sendSet = async (p, pages, nodes, extra) => {
  pdfs.set('set.pdf', await set(...pages));
  await p.send(walk({ ...floor('set', nodes), name: 'Set', ...extra }));
};

test('pages changed, moved and added at once: the file stays one, with the changed page drawn anew', async () => {
  const p = project();
  await sendSet(p, [10, 20, 30], [node('A-1', 0.3), node('A-2', 0.6), node('B-1', 0.3, 1), node('C-1', 0.3, 2)]);
  const now = [node('C-1', 0.3), node('N-1', 0.3, 1), node('A-1', 0.3, 2), node('A-2', 0.6, 2), node('B-1', 0.3, 3)];
  const want = (first) => [['Hotel.pdf', [[first, 'A-1', 'A-2'], [20, 'B-1'], [30, 'C-1']]], ['Hotel, page 2.pdf', [[40, 'N-1']]]];
  await sendSet(p, [30, 40, 11, 20], now);
  assert.deepEqual(await pagesOf(p, [10, 11, 20, 30, 40]), want(11));
  await sendSet(p, [30, 40, 11, 20], now);
  assert.deepEqual(await pagesOf(p, [10, 11, 20, 30, 40]), want(11), 'sent again, nothing doubles');
  await sendSet(p, [30, 40, 12, 20], now);
  assert.deepEqual(await pagesOf(p, [10, 11, 12, 20, 30, 40]), want(12), 'the page changed once more');
});

const names = ['Hotel - Set, page 1.pdf', 'Hotel - Set, page 2.pdf', 'Hotel - Set, page 3.pdf'];
test('a new page does not take the file of a deleted one by its name', async () => {
  const p = project();
  await sendSet(p, [10, 20], [node('A-1', 0.3), node('B-1', 0.3, 1)], { pageNames: names.slice(0, 2) });
  await sendSet(p, [10, 40], [node('A-1', 0.3), node('N-1', 0.3, 1)], { pageNames: names.slice(0, 2) });
  const seen = (await pagesOf(p, [10, 20, 40])).flatMap(([, pages]) => pages);
  assert.deepEqual(seen.map(([x, ...tags]) => [x, tags.includes('N-1'), tags.includes('A-1')]).sort((a, b) => a[0] - b[0]), [[10, false, true], [20, false, false], [40, true, false]]);
});

test('devices moved to a copy of their page: each page keeps a file of its own', async () => {
  const p = project();
  await sendSet(p, [10, 20], [node('A-1', 0.3), node('A-2', 0.6), node('A-3', 0.8), node('B-1', 0.3, 1)], { pageNames: names.slice(0, 2) });
  const now = [node('A-1', 0.3), node('A-2', 0.6), node('A-3', 0.8, 1), node('B-1', 0.3, 2)];
  await sendSet(p, [10, 10, 20], now, { pageNames: names });
  const tags = () => pagesOf(p, [10, 20]).then((docs) => docs.flatMap(([, pages]) => pages).sort((a, b) => a.join().localeCompare(b.join())));
  assert.deepEqual(await tags(), [[10, 'A-1', 'A-2'], [10, 'A-3'], [20, 'B-1']]);
  await sendSet(p, [10, 10, 20], now, { pageNames: names });
  assert.deepEqual(await tags(), [[10, 'A-1', 'A-2'], [10, 'A-3'], [20, 'B-1']], 'sent again, nothing doubles');
});
