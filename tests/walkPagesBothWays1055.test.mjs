// One walk that goes to Plot and straight to Survey: each page of it is one drawing, whatever was moved, renamed or
// deleted in the walk, in Plot or in Survey in between (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { openJobSheets } from '../src/suite/jobSheets.js';
import { movePlan } from '../src/suite/planMove.js';
import { openWalkSheets } from '../src/suite/walkSheets.js';
import { FILED_AS_META, PLOT_JOB_META, SENT_TO_PLOT_META } from '../src/suite/walkthruHandoff.js';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';

/** One page for each word: a different word draws a different line. */
const pdf = async (...words) => {
  const doc = await PDFDocument.create();
  for (const word of words) doc.addPage([300, 200]).drawLine({ start: { x: 0, y: 0 }, end: { x: word.length * 10, y: word.charCodeAt(0) } });
  return new Blob([await doc.save()], { type: 'application/pdf' });
};
const stored = { one: await pdf('plan'), two: await pdf('roof'), book: await pdf('plan', 'roof') };
const readFile = async (path) => stored[path] || null;
const marker = (id, pageNumber = 1) => ({ id, suiteId: id, pageNumber, suiteOrigin: { app: 'walkthru' }, suiteWalkBaseline: {} });
const file = (id, name, path, markers, more = {}) => ({ id, name, file_path: path, plotJob: null, markupJobs: [], walkDevices: {}, markers: Object.fromEntries(markers.map((one) => [one.id, one])), ...more });
const sheet = (id, name, path, markers, floorId, more = {}) => file(id, name, path, markers, { plotJob: { jobId: 'job-1', pages: [{ pageNumber: 1, nativeId: id }] }, walkPage: `walkthru:${floorId}:0`, ...more });
const node = (id, page = 0) => ({ id, suite_device_id: id, page_index: page, x_norm: 0.5, y_norm: 0.5 });
const floor = (id, nodes, more = {}) => ({ id, name: id, page_count: 1, markups: [], nodes, ...more });
const land = async (files, floors, which, blob) => {
  const place = openWalkSheets({ files, readFile, floors });
  const one = floors.find(({ id }) => id === which);
  return (await place({ floor: one, name: `${one.name}.pdf`, blob, nodes: one.nodes, pageLocations: [] }))
    .map(({ document, name, nodes, keepSpots }) => [document?.id || null, document ? undefined : name, nodes.map(({ id }) => id), Boolean(keepSpots)]);
};

test('a device the walker moved to another floor stays on its Plot sheet, and that floor keeps its own', async () => {
  const files = [sheet('s1', 'B01 First.pdf', 'one', [marker('a'), marker('b')], 'f1'), sheet('s2', 'B02 Roof.pdf', 'two', [marker('c')], 'f2')];
  const floors = [floor('f1', [node('a')]), floor('f2', [node('c'), node('b')])];
  assert.deepEqual(await land(files, floors, 'f2', stored.two), [['s2', undefined, ['c'], true], ['s1', undefined, ['b'], true]]);
  assert.deepEqual(await land(files, floors, 'f1', stored.one), [['s1', undefined, ['a'], true]]);
});

test('every device moved off a floor says nothing of which drawing a page is', async () => {
  const files = [sheet('s1', 'B01 First.pdf', 'one', [marker('a')], 'f1')];
  const floors = [floor('f1', []), floor('f2', [node('a')])];
  const [own, away] = await land(files, floors, 'f2', stored.two);
  assert.deepEqual([own[0], own[2]], [null, []], 'the new floor is a drawing of its own');
  assert.deepEqual(away, ['s1', undefined, ['a'], true]);
});

test('the sheet of a floor that is gone from the walk is not taken by the floor its devices went to', async () => {
  const files = [sheet('s1', 'B01 First.pdf', 'one', [marker('a'), marker('b')], 'gone'), sheet('s2', 'B02 Roof.pdf', 'two', [marker('c')], 'f2')];
  const [own] = await land(files, [floor('f2', [node('a'), node('b'), node('c')])], 'f2', stored.two);
  assert.equal(own[0], 's2');
});

test('a page with nothing on it is known by the walk\u2019s own id for it, whatever it is called or draws now', async () => {
  const floors = [floor('f1', [], { name: 'Renamed' })];
  const blob = await pdf('a new plan');
  assert.equal((await land([sheet('s1', 'B01 First.pdf', 'one', [], 'f1')], floors, 'f1', blob))[0][0], 's1');
  assert.equal((await land([file('d1', 'First.pdf', 'one', [], { walkPages: { walk: { 1: 'f1:0' } } })], floors, 'f1', blob))[0][0], 'd1');
  assert.equal((await land([sheet('s9', 'B09 Attic.pdf', 'one', [], 'f9')], floors, 'f1', blob))[0][0], null);
  // Two pages in one PDF, and only one of them here: the whole file is not that drawing.
  const two = [floor('f1', [], { name: 'Book', page_count: 2 })];
  assert.equal((await land([file('d1', 'First.pdf', 'one', [], { walkPages: { walk: { 1: 'f1:0' } } })], two, 'f1', stored.book))[0][0], null);
  assert.equal((await land([file('d2', 'Book.pdf', 'book', [], { walkPages: { walk: { 1: 'f1:0', 2: 'f1:1' } } })], two, 'f1', await pdf('new', 'pages')))[0][0], 'd2');
});

const send = async ({ name, meta, renameDocument }) => {
  const doc = { byPage: {}, markers: {}, meta: { ...meta } };
  const handle = {
    getByPage: () => doc.byPage, applyByPage: (next) => { doc.byPage = next; },
    getSurveyMarkers: () => ({ ...doc.markers }), applySurveyMarkers: (next) => { doc.markers = { ...next }; },
    getMeta: (key) => structuredClone(doc.meta[key] ?? null), setMeta: (key, value) => { doc.meta[key] = structuredClone(value); },
    drain: async () => {}, flushSnapshot: async () => {}, destroy: async () => {},
  };
  const document = { id: 'doc', name: 'Office - Lobby.pdf', filedAs: 'Office - Lobby.pdf' };
  await sendWalkToProject({
    supabase: {}, walk: { walk: { id: 'walk', name: 'Office' }, nodeTypes: [{ id: 'cam', name: 'Camera' }], floors: [
      { id: 'f1', name, page_count: 1, asset: { format: 'pdf', storage_path: 'f1.pdf', page_count: 1 }, nodes: [{ id: 'a', suite_device_id: 'a', page_index: 0, x_pct: 0.5, y_pct: 0.5, node_type_id: 'cam', title: 'C-1' }] },
    ] },
    template: { entities: [], modules: [{ id: 'm', categories: [{ id: 'c', name: 'Camera' }] }] }, moduleId: 'm', categoryFor: { cam: 'c' },
    addPdfToProject: async () => { throw new Error('a second drawing'); }, openDoc: async () => handle, pageSizes: async () => () => ({ width: 300, height: 200 }),
    download: async () => ({ data: stored.one, error: null }), newId: () => 'new',
    place: async ({ blob, nodes, pageLocations }) => [{ blob, nodes, pageLocations, markups: [], pages: [[1, 1]], name: `Office - ${name}.pdf`, filedAs: `Office - ${name}.pdf`, document, same: true }],
    renameDocument,
  });
  return doc.meta[FILED_AS_META];
};

test('a floor renamed in the walk, with nothing new drawn, renames its drawing here', async () => {
  const asked = [];
  const renameDocument = async (document, name) => { asked.push([document.id, name]); return true; };
  assert.equal(await send({ name: 'Entry', meta: { [FILED_AS_META]: 'Office - Lobby.pdf' }, renameDocument }), 'Office - Entry.pdf');
  assert.deepEqual(asked, [['doc', 'Office - Entry.pdf']]);
  await send({ name: 'Lobby', meta: { [FILED_AS_META]: 'Office - Lobby.pdf' }, renameDocument });
  assert.equal(asked.length, 1, 'the same name asks nothing');
});

test('where the drawing can\u2019t be renamed it keeps saying the name it came with, or the crew would seem to have named it', async () => {
  for (const renameDocument of [undefined, async () => false]) {
    assert.equal(await send({ name: 'Entry', meta: { [FILED_AS_META]: 'Office - Lobby.pdf' }, renameDocument }), 'Office - Lobby.pdf');
  }
});

test('a drawing the crew renamed before Plot had it keeps the crew\u2019s name when Plot\u2019s sheet takes its place', async () => {
  const named = async (name) => {
    const here = file('d1', name, 'one', [marker('a')], { filedAs: 'Office.pdf', walkPages: { walk: { 1: 'f1:0' } } });
    const one = { ...floor('p1', [{ ...node('a'), node_type_id: 'cam' }], { name: 'B02 First Floor', walkPage: 'walkthru:f1:0' }) };
    const place = await openJobSheets({ supabase: null, projectId: null, jobId: 'job-1', jobName: 'Office', files: [here], sure: true, readMarks: async () => here, readFile, sheets: [{ name: 'Office - B02 First Floor.pdf', floor: one }] });
    const { document, keepName } = await place(one, await pdf('sheet'));
    return [document?.id, Boolean(keepName)];
  };
  assert.deepEqual(await named('Crew room.pdf'), ['d1', true]);
  assert.deepEqual(await named('Office.pdf'), ['d1', false]);
});

test('what Plot was told of a device moves with the plan, so the crew\u2019s next note stands in for it', () => {
  const page = { width: 1000, height: 800, rotation: 0 };
  const onSheet = (x) => ({ box: { x, y: 0.25, width: 0.5, height: 0.5 }, widthPt: 1000, heightPt: 800 });
  const spot = { app: 'plot', pageId: 'B02', x: 0.4, y: 0.4, center: { x: 400, y: 320 }, page };
  const told = (x, y) => ({ 'job-1': { told: { devices: { cam: { of: JSON.stringify(['C-1', '', 'B02', { x, y }]), told: { notes: ['First'] } } } } } });
  let markers = { m: { id: 'm', suiteId: 'cam', pageNumber: 1, bounds: { x: 390, y: 310, width: 20, height: 20 }, suiteOrigin: spot, suiteWalkBaseline: {} } };
  const meta = {
    [PLOT_JOB_META]: { jobId: 'job-1', pages: [{ pageNumber: 1, pageId: 'B02', walk: onSheet(0.1), page }] },
    [SENT_TO_PLOT_META]: told(0.4, 0.4),
  };
  const handle = {
    getByPage: () => ({}), applyByPage: () => {}, getSurveyMarkers: () => markers, applySurveyMarkers: (next) => { markers = next; },
    getMeta: (key) => meta[key] ?? null, setMeta: (key, value) => { meta[key] = value; },
  };
  movePlan({ handle, jobId: 'job-1', pageSize: () => page, plotPages: [{ pageNumber: 1, pageId: 'B02', walk: onSheet(0.2) }] });
  const now = markers.m.suiteOrigin;
  assert.notEqual(now.x, 0.4);
  assert.deepEqual(meta[SENT_TO_PLOT_META], told(now.x, now.y));
});
