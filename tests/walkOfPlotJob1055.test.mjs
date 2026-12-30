// A Plot job is in the Project, and a walk made from that same job comes straight from Walkthru: it lands on the sheets it was made from (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { floorCameFrom, jobToWalk, pageCameFrom } from '../src/suite/jobPackage.js';
import { importReturnedMarkups } from '../src/suite/jobMarkupImport.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { stableId } from '../src/suite/walkthruHandoff.js';
import { openWalkSheets } from '../src/suite/walkSheets.js';

const from = { app: 'plot', jobId: 'job-1', nativeId: 'sheet-legend' };
const pdf = async () => { const doc = await PDFDocument.create(); doc.addPage([1000, 500]); return new Blob([await doc.save()]); };
const sheet = (id, nativeId, markers = {}) => ({ id, name: `${id}.pdf`, file_path: id, markers, markPages: {}, plotJob: { jobId: 'job-1', pages: [{ pageNumber: 1, pageId: id, nativeId }] } });
const camera = { suiteId: 'cam-1', pageNumber: 1 };
const node = (id) => ({ id: `n-${id}`, suite_device_id: id, page_index: 0 });
const mark = { pageNumber: 1, mark: { id: 'walker-1', shape: 'pen' } };

async function land(files, { cameFrom, nodes = [], markups = [] }) {
  const reused = [];
  const blob = await pdf();
  const place = openWalkSheets({ files, readFile: async () => blob, onReuse: (name) => reused.push(name) });
  const parts = await place({ floor: { id: 'floor-1', cameFrom, markups }, name: 'Legend.pdf', blob, nodes, pageLocations: [] });
  return { reused, parts: parts.map((part) => ({ on: part.document?.id || null, same: Boolean(part.same), keepSpots: Boolean(part.keepSpots), nodes: part.nodes.map((one) => one.suite_device_id), marks: (part.markups || []).length })) };
}
const files = () => [sheet('B01', 'sheet-plan', { a: camera }), sheet('A02', 'sheet-legend')];

test('a page with nothing on it is the sheet it came from, not a second drawing', async () => {
  assert.deepEqual(await land(files(), { cameFrom: from }), { reused: ['A02.pdf'], parts: [{ on: 'A02', same: true, keepSpots: true, nodes: [], marks: 0 }] });
});

test('what the walker added lands with its spot; a device Plot placed keeps Plot\u2019s', async () => {
  const { reused, parts } = await land(files(), { cameFrom: { ...from, nativeId: 'sheet-plan' }, nodes: [node('cam-1'), node('new-1')], markups: [mark] });
  assert.deepEqual(parts, [
    { on: 'B01', same: true, keepSpots: true, nodes: ['cam-1'], marks: 0 },
    { on: 'B01', same: true, keepSpots: false, nodes: ['new-1'], marks: 1 },
  ]);
  assert.deepEqual(reused, ['B01.pdf', 'B01.pdf'], 'neither part counts as an added drawing');
});

test('when only the plan came, its spots are not the sheet\u2019s: Plot places what was added', async () => {
  const { parts } = await land(files(), { cameFrom: { ...from, nativeId: 'sheet-plan', part: 'plan' }, nodes: [node('new-1')], markups: [mark] });
  assert.deepEqual(parts, [{ on: 'B01', same: true, keepSpots: true, nodes: ['new-1'], marks: 0 }]);
});

test('a sheet deleted here stays out, and a page of a job that isn\u2019t here comes in', async () => {
  assert.deepEqual((await land([sheet('B01', 'sheet-plan')], { cameFrom: from })).parts, []);
  assert.deepEqual((await land(files(), { cameFrom: { ...from, jobId: 'other' } })).parts, [{ on: null, same: false, keepSpots: false, nodes: [], marks: 0 }]);
});

test('the page is read from the job file and from the walk itself', () => {
  const walk = (sourceApp) => jobToWalk({ sourceApp, job: { suiteJobId: 'w' }, pages: [{ pageId: 'P1', file: 'pages/P1.pdf', cameFrom: from }], items: [] }).floors[0].cameFrom;
  assert.deepEqual(walk('walkthru'), from);
  assert.equal(walk('plot'), undefined);
  // Walkthru's brought-media.ts writes these.
  assert.deepEqual(floorCameFrom('job-page:["plot","job-1","sheet-legend"]'), from);
  assert.deepEqual(floorCameFrom('job-page:["plot","job-1","sheet-legend","plan"]'), { ...from, part: 'plan' });
  for (const id of [null, '', '8a4b', 'job:photo', 'job-page:', 'job-page:{', 'job-page:[]', 'job-page:null']) assert.equal(floorCameFrom(id), null);
  assert.equal(pageCameFrom({ app: 'plot', jobId: 'job-1' }), null);
});

test('a mark of the Plot job is not drawn again by the walk made from it', async () => {
  const WALK = '11111111-1111-4111-8111-111111111111';
  let byPage = { 1: { objects: [{ id: 'own', type: 'rect', data: { id: 'own' } }] } };
  const meta = { [JOB_MARKUPS_META]: [{ key: 'k', id: 'own', sourceId: 'plot-7', jobId: 'job-1', pageNumber: 1 }] };
  const handle = { getByPage: () => byPage, applyByPage: (next) => { byPage = { ...byPage, ...next }; }, getMeta: (key) => meta[key] || null, setMeta: (key, value) => { meta[key] = value; } };
  const draw = (id) => ({ pageNumber: 1, mark: { id, pageId: 'f1', shape: 'rectangle', color: '#00ff00', style: { width: 2 }, points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.2 }] } });
  const bring = async () => (await importReturnedMarkups({ handle, pageSize: () => ({ width: 612, height: 792, rotation: 0 }), jobId: WALK, newId: () => 'new', floor: { markups: [draw(await stableId('kalvoe-mark', WALK, 'plot-7')), draw('walker-1')] } })).marks;
  assert.deepEqual([await bring(), await bring()], [1, 0]);
  assert.deepEqual(byPage[1].objects.map(({ id }) => id), ['own', 'new']);
});

// The other way: drawings made here went to Walkthru, and the walk comes back with each page as a plan of its own.
const ours = (nativeId) => ({ app: 'survey', jobId: 'project-1', nativeId });
const drawing = (id, markers = {}, more = {}) => ({ id, name: `${id}.pdf`, file_path: id, markers, markPages: {}, plotJob: null, ...more });
async function landInBook(files, floor, pages = 3) {
  const doc = await PDFDocument.create();
  for (let page = 0; page < pages; page += 1) doc.addPage([1000, 500]).drawRectangle({ x: 10 + page * 50, y: 10, width: 30, height: 30 });
  const book = new Blob([await doc.save()]);
  const one = await pdf();
  const place = openWalkSheets({ files, readFile: async () => book });
  const parts = await place({ floor: { id: 'floor-1', markups: [], ...floor }, name: 'Set, Page 1.pdf', blob: one, nodes: floor.nodes || [], pageLocations: [] });
  return parts.map((part) => ({ on: part.document?.id || null, same: Boolean(part.same), whole: part.blob === book, pages: part.pages, nodes: part.nodes.map((node) => [node.suite_device_id, node.page_index]), marks: (part.markups || []).map(({ pageNumber }) => pageNumber) }));
}

test('page 1 of a long PDF comes back to page 1, and the PDF keeps its other pages', async () => {
  const book = drawing('book', { a: { suiteId: 'cam-1', pageNumber: 1 } });
  assert.deepEqual(await landInBook([book], { cameFrom: ours('book:1'), nodes: [node('cam-1')] }), [{ on: 'book', same: true, whole: true, pages: [[1, 1]], nodes: [['cam-1', 0]], marks: [] }]);
});

test('a page with no device goes back to its page, with what the walker drew on it', async () => {
  assert.deepEqual(await landInBook([drawing('book')], { cameFrom: ours('book:3'), nodes: [node('new-1')], markups: [mark] }), [{ on: 'book', same: true, whole: true, pages: [[1, 3]], nodes: [['new-1', 2]], marks: [3] }]);
});

test('a drawing with a new name or a newer version here is still the one', async () => {
  assert.equal((await landInBook([drawing('book', {}, { name: 'Another name.pdf' })], { cameFrom: ours('book:2') }, 1))[0].on, 'book');
  assert.equal((await landInBook([drawing('newer', {}, { earlierIds: ['older', 'book'] })], { cameFrom: ours('book:1') }))[0].on, 'newer');
  assert.equal((await landInBook([drawing('other')], { cameFrom: ours('book:1') }))[0].on, null, 'one that is gone comes in as a drawing of its own');
});

test('once Plot has the drawing, its devices are on Plot\u2019s sheet and stay there', async () => {
  const parts = await landInBook([sheet('B01', 'sheet-plan', { a: camera }), drawing('book')], { cameFrom: ours('book:1'), nodes: [node('cam-1')] });
  assert.deepEqual(parts.map(({ on, nodes }) => [on, nodes.length]), [['B01', 1]]);
});
