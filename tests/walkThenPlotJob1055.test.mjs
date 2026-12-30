// KAL-1055: a walk goes to Survey, and later the Plot job made from it. Each
// drawing, device and mark is there once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { openJobSheets } from '../src/suite/jobSheets.js';
import { markPrint } from '../src/suite/surveyMarkup.js';
import { deviceHomes, openWalkSheets } from '../src/suite/walkSheets.js';
import { buildWalkMarkers } from '../src/suite/walkthruHandoff.js';
import { suiteFieldsFromRowData } from '../src/survey/suiteMarkerFields.js';

const pdf = async (pages) => {
  const doc = await PDFDocument.create();
  for (let n = 0; n < pages; n += 1) doc.addPage([100 + n, 100]);
  return new Blob([await doc.save()]);
};
const marker = (suiteId, pageNumber = 1) => ({ suiteId, pageNumber, suiteOrigin: { page: {} }, suiteWalkBaseline: {} });
const file = (id, name, ids, more = {}) => ({
  id, name, file_path: id, markupJobs: [], plotJob: null, walkDevices: { 'walk-1': {} },
  markers: Object.fromEntries(ids.map((one, n) => [`${id}-${n}`, typeof one === 'string' ? marker(one) : one])), ...more,
});
const floor = (...ids) => ({ nodes: ids.map((id) => ({ suite_device_id: id })) });

async function placeOf(files, sheets, pagesIn = {}) {
  const place = await openJobSheets({
    supabase: null, projectId: null, jobId: 'job-1', jobName: 'School', files, sure: true,
    readMarks: async (id) => files.find((one) => one.id === id),
    readFile: async (path) => pdf(pagesIn[path] || 1),
    sheets: sheets.map(([name, on]) => ({ name, floor: on })),
  });
  return Promise.all(sheets.map(async ([, on]) => (await place(on, await pdf(1))).document?.id || null));
}

test('a sheet with another title takes the place of the walk drawing its devices are on', async () => {
  const files = [file('w1', 'School - High School 1.pdf', ['a', 'b', 'c']), file('w2', 'School - Roof.pdf', ['d', 'e'])];
  assert.deepEqual(await placeOf(files, [
    ['School - A01 Cover.pdf', floor()],
    ['School - B02 High School 1 \u2014 Basement.pdf', floor('a', 'b', 'c', 'new')],
    ['School - B03 High School 5.pdf', floor('d', 'e')],
  ]), [null, 'w1', 'w2']);
});

test('one shared device, another job, or a file of more pages does not take the place', async () => {
  const sheet = [['School - B02 Basement.pdf', floor('a', 'b', 'c')]];
  assert.deepEqual(await placeOf([file('w1', 'School - Yard.pdf', ['a', 'x', 'y'])], sheet), [null]);
  assert.deepEqual(await placeOf([file('w1', 'Copy.pdf', ['a', 'b', 'c'], { plotJob: { jobId: 'job-2' } })], sheet), [null]);
  assert.deepEqual(await placeOf([file('w1', 'School - Plans.pdf', ['a', 'b', marker('c', 2)])], sheet), [null]);
  assert.deepEqual(await placeOf([file('w1', 'School - Plans.pdf', ['a', 'b', 'c'])], sheet, { w1: 3 }), [null]);
  // Survey's own marker with the id typed on it was not brought by the walk.
  assert.deepEqual(await placeOf([file('w1', 'School - Plans.pdf', [{ suiteId: 'a', pageNumber: 1 }])], [['School - B02 Basement.pdf', floor('a')]]), [null]);
});

test('devices on a walk file that stays move to the Plot sheets, for a Plot job only', () => {
  const files = [file('w1', 'School - Plans.pdf', ['a', marker('b', 2)]), file('p2', 'Copy.pdf', ['c'], { plotJob: { jobId: 'job-2' } })];
  assert.deepEqual([...deviceHomes(files, 'job-1', { fromPlot: true }).keys()], ['a', 'b']);
  assert.equal(deviceHomes(files, 'job-1').size, 0);
});

const PAGE = { width: 612, height: 792, rotation: 0 };
function page() {
  let byPage = {}; const meta = {}; let made = 0;
  const handle = { getByPage: () => byPage, applyByPage: (next) => { byPage = { ...byPage, ...next }; }, getMeta: (key) => meta[key] || null, setMeta: (key, value) => { meta[key] = value; } };
  const bring = (jobId, mark) => importJobMarkups({
    handle, floor: { markups: [{ pageNumber: 1, mark: { pageId: jobId, shape: 'rectangle', color: '#ff0000', style: { width: 2 }, ...mark } }] }, pageSize: () => PAGE, jobId, newId: () => `new-${made += 1}`,
  }).marks;
  return { bring, objects: () => byPage[1]?.objects || [], set: (objects) => { byPage = { 1: { objects } }; }, meta };
}
const atTop = { points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.2 }] };
const lower = { points: [{ x: 0.2, y: 0.5 }, { x: 0.4, y: 0.6 }] };

test('a mark the walk brought moves to its spot on the Plot sheet, and is there once', () => {
  const { bring, objects, meta } = page();
  assert.equal(bring('walk-1', { id: 'm1', ...atTop }), 1);
  const [{ id, top }] = objects();
  assert.equal(bring('job-1', { id: 'field-mark-m1', ...lower }), 0);
  assert.deepEqual(objects().map((one) => one.id), [id]);
  assert.ok(objects()[0].top > top + 200);
  assert.deepEqual(meta[JOB_MARKUPS_META].map((entry) => [entry.jobId, entry.id]), [['walk-1', id], ['job-1', id]]);
  assert.equal(bring('job-1', { id: 'field-mark-m1', ...lower }), 0);
  assert.equal(objects().length, 1);
});

test('a walk mark deleted in Survey stays out when the Plot job comes', () => {
  const { bring, objects, set } = page();
  bring('walk-1', { id: 'm1', ...atTop });
  set([]);
  assert.equal(bring('job-1', { id: 'field-mark-m1', ...lower }), 0);
  assert.equal(objects().length, 0);
});

test('a walk mark moved or recoloured in Survey stays so when the Plot job comes, and Plot can see that it changed', () => {
  const { bring, objects, set, meta } = page();
  bring('walk-1', { id: 'm1', ...atTop });
  const [drawn] = objects();
  set([{ ...drawn, left: drawn.left + 40, stroke: '#00aa00' }]);
  const plots = { id: 'field-mark-m1', ...lower };
  assert.equal(bring('job-1', plots), 0);
  assert.deepEqual(objects().map(({ id, left, stroke }) => ({ id, left, stroke })), [{ id: drawn.id, left: drawn.left + 40, stroke: '#00aa00' }]);
  const entry = meta[JOB_MARKUPS_META].find(({ jobId }) => jobId === 'job-1');
  assert.equal(entry.id, drawn.id);
  assert.notEqual(entry.print, markPrint(objects()[0], PAGE));
  bring('job-1', plots);
  assert.equal(objects().length, 1);
  assert.equal(objects()[0].stroke, '#00aa00', 'and when it comes again');
});

test('a dash or an opacity given to a walk mark in Survey is there for Plot to see, though the mark sits where it sat', () => {
  for (const look of [{ strokeDashArray: [6, 4] }, { opacity: 0.4 }]) {
    const { bring, objects, set, meta } = page();
    bring('walk-1', { id: 'm1', ...atTop });
    set([{ ...objects()[0], ...look }]);
    assert.equal(bring('job-1', { id: 'field-mark-m1', ...atTop }), 0);
    const [now] = objects();
    for (const [name, value] of Object.entries(look)) assert.deepEqual(now[name], value);
    assert.notEqual(meta[JOB_MARKUPS_META].find(({ jobId }) => jobId === 'job-1').print, markPrint(now, PAGE));
  }
});

test('a dash the designer gave a walk mark in Plot shows here when Plot says it changed it, unless the crew changed the mark', () => {
  const plots = { id: 'field-mark-m1', ...atTop, style: { width: 2, dash: 'dashed' } };
  const dashed = ({ strokeDashArray }) => Boolean(strokeDashArray?.length);
  const { bring, objects } = page();
  bring('walk-1', { id: 'm1', ...atTop });
  const [{ id }] = objects();
  assert.equal(bring('job-1', { ...plots, changedHere: true }), 0);
  assert.deepEqual(objects().map((one) => [one.id, dashed(one)]), [[id, true]]);
  const crew = page();
  crew.bring('walk-1', { id: 'm1', ...atTop });
  crew.set([{ ...crew.objects()[0], stroke: '#00aa00' }]);
  crew.bring('job-1', { ...plots, changedHere: true });
  assert.deepEqual(crew.objects().map((one) => [one.stroke, dashed(one)]), [['#00aa00', false]]);
});

const note = (bring, set, objects, { here, plot }) => {
  bring('walk-1', { id: 'm1', shape: 'text', text: 'Core here', ...atTop });
  if (here) set(objects().map((one) => ({ ...one, text: here })));
  return bring('job-1', { id: 'field-mark-m1', shape: 'text', text: plot || 'Core here', ...lower });
};

test('words changed on a walk mark in Survey stay when Plot has the walk\u2019s words still', () => {
  const { bring, objects, set, meta } = page();
  assert.equal(note(bring, set, objects, { here: 'Core here at 9 AM' }), 0);
  assert.deepEqual(objects().map((one) => one.text), ['Core here at 9 AM']);
  const entry = meta[JOB_MARKUPS_META].find(({ jobId }) => jobId === 'job-1');
  assert.notEqual(entry.print, markPrint(objects()[0], PAGE), 'so Plot is asked');
});

test('words only Plot changed take the place of the walk\u2019s', () => {
  const { bring, objects, set } = page();
  assert.equal(note(bring, set, objects, { plot: 'Core moved' }), 0);
  assert.deepEqual(objects().map((one) => one.text), ['Core moved']);
});

test('words changed in Survey and in Plot stay beside each other', () => {
  const { bring, objects, set } = page();
  assert.equal(note(bring, set, objects, { here: 'Core here at 9 AM', plot: 'Core moved' }), 1);
  assert.deepEqual(objects().map((one) => one.text), ['Core here at 9 AM', 'Core moved']);
  assert.equal(new Set(objects().map((one) => one.id)).size, 2);
});

test('a drawing filled before words were kept still has both when they differ', () => {
  const { bring, objects, set, meta } = page();
  bring('walk-1', { id: 'm1', shape: 'text', text: 'Core here', ...atTop });
  meta[JOB_MARKUPS_META] = meta[JOB_MARKUPS_META].map(({ words: _words, ...entry }) => entry);
  set(objects().map((one) => ({ ...one, text: 'Core here at 9 AM' })));
  assert.equal(bring('job-1', { id: 'field-mark-m1', shape: 'text', text: 'Core here', ...lower }), 1);
  assert.equal(objects().length, 2);
});

// The walk comes again after its Plot job.
const TEMPLATE = { id: 't1', modules: [{ id: 'm1', categories: [{ id: 'c1', name: 'Camera', checklist: [] }] }] };
const arrive = ({ title, location = null, note = '', from, page }, existing = {}, plotDevices = null) => buildWalkMarkers({
  nodes: [{ suite_device_id: 'cam', title, location, node_type_id: 'n1', ...(note ? { note } : {}), x_pct: 0.5, y_pct: 0.5, page_index: 0, ...(page ? { origin_page_id: page } : {}) }],
  nodeTypes: [{ id: 'n1', name: 'Camera' }], template: TEMPLATE, moduleId: 'm1', categoryFor: { n1: 'c1' },
  pageSize: () => PAGE, existingMarkers: existing, newId: () => 'k1', now: 'now', fromWalkApp: from === 'walk', plotDevices,
}).markers;
const PLOT_HAS = { cam: ['C-1-01', 'B02'] };

test('the walk sent again, unchanged, leaves the designer\u2019s name and Location', () => {
  const walk = { title: 'Cam 1', location: 'Lobby', from: 'walk', page: 'P01' };
  const plot = { title: 'C-1-01', location: 'North lobby', from: 'plot', page: 'B02' };
  const both = arrive(plot, arrive(walk));
  assert.deepEqual([both.k1.name, both.k1.location], ['C-1-01', 'North lobby']);
  assert.deepEqual(arrive(walk, both, PLOT_HAS).k1, both.k1);
  // The words the walk said last are kept when the marker is saved.
  assert.equal(suiteFieldsFromRowData(both.k1).suiteWalkBaseline.walk.location, 'Lobby');
});

test('a Location the walk did change shows, stays when the job comes again, and still counts as new for Plot', () => {
  const walk = { title: 'Cam 1', location: 'Lobby', from: 'walk', page: 'P01' };
  const plot = { title: 'C-1-01', location: 'Lobby', from: 'plot', page: 'B02' };
  const both = arrive(plot, arrive(walk));
  const late = arrive({ ...walk, title: 'Cam one', location: 'Roof' }, both, PLOT_HAS);
  assert.deepEqual([late.k1.name, late.k1.location, late.k1.suiteWalkBaseline.location], ['C-1-01', 'Roof', 'Lobby']);
  assert.equal(late.k1.suiteOrigin.pageId, 'B02');
  assert.equal(arrive(plot, late).k1.location, 'Roof');
  // Plot took it, and then changed it: Plot's word counts again.
  const taken = arrive({ ...plot, location: 'Roof' }, late);
  assert.equal(arrive({ ...plot, location: 'Roof, east' }, taken).k1.location, 'Roof, east');
});

test('a device Plot has on another sheet stays there when the walk comes again', async () => {
  const files = [
    file('p1', 'School - B02 Basement.pdf', ['a', 'b'], { plotJob: { jobId: 'job-1' } }),
    file('p2', 'School - B03 Yard.pdf', ['c'], { plotJob: { jobId: 'job-1' } }),
  ];
  const place = openWalkSheets({ files, readFile: async () => pdf(1) });
  const node = (id) => ({ suite_device_id: id, page_index: 0 });
  const parts = await place({ floor: {}, name: 'School - High School 1.pdf', blob: await pdf(1), nodes: ['a', 'b', 'c', 'new'].map(node), pageLocations: [{ page_index: 0, building: 'Main' }] });
  assert.deepEqual(parts.map((part) => [part.document.id, part.nodes.map((one) => one.suite_device_id), part.pageLocations.length]), [['p1', ['a', 'b', 'new'], 1], ['p2', ['c'], 0]]);
});
