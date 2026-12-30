// KAL-1055: a walk goes to Survey, and later the Plot job made from it. Each
// drawing, device and mark is there once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { openJobSheets } from '../src/suite/jobSheets.js';
import { deviceHomes } from '../src/suite/walkSheets.js';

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

test('words changed on a walk mark in Survey stay beside Plot\u2019s', () => {
  const { bring, objects, set } = page();
  bring('walk-1', { id: 'm1', shape: 'text', text: 'Core here', ...atTop });
  set(objects().map((one) => ({ ...one, text: 'Core here at 9 AM' })));
  assert.equal(bring('job-1', { id: 'field-mark-m1', shape: 'text', text: 'Core here', ...lower }), 1);
  assert.deepEqual(objects().map((one) => one.text), ['Core here at 9 AM', 'Core here']);
  assert.equal(new Set(objects().map((one) => one.id)).size, 2);
});
