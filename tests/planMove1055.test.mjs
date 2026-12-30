// KAL-1055: a Plot sheet takes the place of a walk's file. The plan sits
// smaller inside the title block there, and what is on the file goes along.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { openJobSheets } from '../src/suite/jobSheets.js';
import { moveMark, movePlan, openWalkPages, stepOf, walkPagesOf } from '../src/suite/planMove.js';
import { PLOT_JOB_META, WALK_DEVICES_META, buildWalkMarkers } from '../src/suite/walkthruHandoff.js';
import { jobToWalk } from '../src/suite/jobPackage.js';
import { surveyMarkups } from '../src/suite/surveyMarkup.js';
import { calloutToAnnotationObject, annotationObjectToCallout } from '../src/utils/calloutAnnotationBridge.js';
import { getAnnotationBBox } from '../src/utils/svgBoundingBox.js';
import { MEASURE_SCALES_META_KEY, metaScaleForPage } from '../src/utils/measure/measureScale.js';

const PAGE = { width: 1000, height: 800, rotation: 0 };
// Half as big, from 100 across and 200 down.
const BOX = { box: { x: 0.1, y: 0.25, width: 0.5, height: 0.5 }, widthPt: 1000, heightPt: 800 };
const sheet = (walk = BOX) => [{ pageNumber: 1, pageId: 'B02', ...(walk ? { walk } : {}) }];

function file({ objects = [], markers = {}, meta = {} } = {}) {
  let byPage = { 1: { objects } };
  let held = markers;
  const handle = {
    getByPage: () => byPage, applyByPage: (next) => { byPage = next; },
    getSurveyMarkers: () => held, applySurveyMarkers: (next) => { held = next; },
    getMeta: (key) => meta[key] ?? null, setMeta: (key, value) => { meta[key] = value; },
  };
  return { handle, meta, objects: () => byPage[1].objects, markers: () => held, move: (plotPages = sheet(), page = PAGE) => movePlan({ handle, plotPages, pageSize: () => page, jobId: 'job-1' }) };
}
const OF_WALK = { [WALK_DEVICES_META]: { 'walk-1': { cam: ['C-1', ''] } } };
const near = (a, b, words) => assert.ok(Math.abs(a - b) < 0.6, `${words}: ${a} is not ${b}`);

test('every kind of mark follows the plan', () => {
  const pin = { id: 'n', type: 'image', left: 400, top: 200, width: 40, height: 40, scaleX: 1, scaleY: 1, data: { id: 'n', audio: { path: 'a.m4a' } } };
  const callout = calloutToAnnotationObject({
    id: 'c', pageNumber: 1, text: 'Core here', arrowTip: { x: 0.2, y: 0.2 }, knee: { x: 0.3, y: 0.3 }, textBoxPosition: { x: 0.4, y: 0.4 }, textBoxWidth: 0.1, textBoxHeight: 0.05, style: { fontSize: 12, arrowheadStyle: 'openArrow', fillColor: '#ffffff' },
  }, PAGE);
  const one = file({ meta: { ...OF_WALK }, objects: [
    pin,
    { id: 'r', type: 'Rect', left: 200, top: 100, width: 100, height: 60, scaleX: 1, scaleY: 1, strokeWidth: 4, angle: 30 },
    { id: 'l', type: 'Line', left: 100, top: 100, width: 200, height: 100, x1: -100, y1: -50, x2: 100, y2: 50, strokeWidth: 2 },
    { id: 'k', type: 'Circle', left: 500, top: 400, radius: 14, data: { type: 'counter', seriesId: 's' } },
    { id: 'p', type: 'path', left: 0, top: 0, strokeWidth: 2, path: [['M', 10, 20], ['L', 110, 220]] },
    { id: 'u', type: 'group', left: 100, top: 300, width: 80, height: 16, data: { type: 'text-markup', quads: [{ x1: 100, y1: 300, x2: 180, y2: 300, x3: 100, y3: 316, x4: 180, y4: 316 }] } },
    { id: 't', type: 'Textbox', text: 'Look', left: 600, top: 100, width: 120, height: 40, fontSize: 16 },
    callout,
  ] });
  one.move();
  const by = Object.fromEntries(one.objects().map((object) => [object.id || object.data.id, object]));
  // 100 + x / 2 across, 200 + y / 2 down.
  assert.deepEqual([by.n.left, by.n.top, by.n.width * by.n.scaleX], [300, 300, 20]);
  assert.deepEqual(by.n.data.audio, { path: 'a.m4a' });
  assert.deepEqual([by.r.left, by.r.top, by.r.width * by.r.scaleX, by.r.angle], [200, 250, 50, 30]);
  near(by.l.left, 150, 'line left'); near(by.l.top, 250, 'line top'); near(by.l.width, 100, 'line width');
  assert.deepEqual([by.k.left, by.k.top, by.k.radius], [350, 400, 7]);
  const ink = getAnnotationBBox(by.p);
  for (const [side, at] of Object.entries({ left: 105, top: 210, width: 50, height: 100 })) near(ink[side], at, `ink ${side}`);
  assert.deepEqual([by.u.left, by.u.top, by.u.width, by.u.height, by.u.data.quads[0].x4], [150, 350, 40, 8, 190]);
  assert.equal(by.t.fontSize, 8);
  const { arrowTip, textBoxPosition, text } = annotationObjectToCallout(by.c, PAGE);
  near(arrowTip.x * 1000, 200, 'tip'); near(arrowTip.y * 800, 280, 'tip'); 
  // The room round the words keeps its size, so the box can start a little before.
  assert.ok(Math.abs(textBoxPosition.x * 1000 - 300) <= 3 && Math.abs(textBoxPosition.y * 800 - 360) <= 3);
  assert.equal(text, 'Core here');
  const { style } = by.c.data.legacyCallout;
  assert.deepEqual([style.fontSize, style.arrowheadStyle, style.fillColor], [6, 'openArrow', '#ffffff']);
});

test('a length on the page reads the same after the plan got smaller', () => {
  const scale = { ptPerUnit: 9, unit: 'ft', label: '1/8" = 1\'' };
  const line = { id: 'l', type: 'Line', left: 100, top: 100, width: 90, height: 0, x1: -45, y1: 0, x2: 45, y2: 0, strokeWidth: 1, data: { measure: { kind: 'length', scale } } };
  const one = file({ meta: { ...OF_WALK, [MEASURE_SCALES_META_KEY]: { all: null, pages: { 1: scale } } }, objects: [line] });
  one.move();
  const [now] = one.objects();
  near(now.width / now.data.measure.scale.ptPerUnit, 10, 'feet');
  assert.equal(metaScaleForPage(one.meta[MEASURE_SCALES_META_KEY], 1).ptPerUnit, 4.5);
});

test('it moves once, and again only when Plot moves the plan', () => {
  const one = file({ meta: { ...OF_WALK }, objects: [{ id: 'r', type: 'Rect', left: 200, top: 100, width: 100, height: 60 }] });
  one.move();
  one.meta[PLOT_JOB_META] = { jobId: 'job-1', pages: sheet().map((page) => ({ ...page, page: PAGE })) };
  one.move();
  assert.deepEqual([one.objects()[0].left, one.objects()[0].top], [200, 250]);
  one.move(sheet({ ...BOX, box: { ...BOX.box, x: 0.2 } }));
  assert.deepEqual([one.objects()[0].left, one.objects()[0].top], [300, 250]);
});

test('nothing moves on a file no walk brought, for another plan, or when Plot does not say', () => {
  const rect = { id: 'r', type: 'Rect', left: 200, top: 100, width: 100, height: 60 };
  const still = (one, pages) => { one.move(pages); assert.deepEqual(one.objects(), [rect]); };
  still(file({ objects: [rect] }));
  still(file({ meta: { ...OF_WALK }, objects: [rect] }), sheet(null));
  // Turned a quarter, so its sides changed places.
  still(file({ meta: { ...OF_WALK, [JOB_MARKUPS_META]: [{ jobId: 'walk-1', pageNumber: 1, page: { width: 800, height: 1000 } }] }, objects: [rect] }));
  still(file({ meta: { ...OF_WALK }, objects: [rect] }), sheet({ ...BOX, box: { ...BOX.box, height: 0.3 } }));
});

test('Plot says where the walk\u2019s page is, and a wrong box is not read', () => {
  const job = (walk) => ({ format: 'kalvoe.job', version: 1, sourceApp: 'plot', job: { suiteJobId: 'job-1', name: 'School' }, items: [], annotations: [],
    pages: [{ pageId: 'B02', file: 'pages/B02.pdf', pageIndex: 0, plan: { box: {}, walk } }] });
  const read = (walk) => jobToWalk(job(walk)).floors[0].plotPages[0].walk;
  assert.deepEqual(read({ page: 'walkthru:a', ...BOX }), BOX);
  for (const wrong of [undefined, {}, { ...BOX, box: { ...BOX.box, width: 0 } }, { ...BOX, widthPt: 'wide' }]) assert.equal(read(wrong), undefined);
});

// A device sent straight from Walkthru has the walk's spot and no way back to Plot yet.
const TEMPLATE = { id: 't1', modules: [{ id: 'm1', categories: [{ id: 'c1', name: 'Camera', checklist: [] }] }] };
const arrive = (at, page, existing = {}, newToJob = null) => buildWalkMarkers({
  nodes: [{ suite_device_id: 'cam', title: 'Cam', node_type_id: 'n1', x_pct: at, y_pct: at, page_index: 0, ...(page ? { origin_page_id: page } : {}) }],
  nodeTypes: [{ id: 'n1', name: 'Camera' }], template: TEMPLATE, moduleId: 'm1', categoryFor: { n1: 'c1' },
  pageSize: () => PAGE, existingMarkers: existing, newId: () => 'k1', now: 'now', fromWalkApp: !page, newToJob,
}).markers;
const middle = ({ bounds }) => [Math.round(bounds.x + bounds.width / 2), Math.round(bounds.y + bounds.height / 2)];

test('a device sent straight from the walk takes Plot\u2019s spot, and one moved in the field keeps its own', () => {
  const one = file({ meta: { ...OF_WALK }, markers: arrive(0.5) });
  one.move();
  assert.deepEqual(middle(one.markers().k1), [350, 400]);
  const taken = arrive(0.4, 'B02', one.markers(), () => true).k1;
  assert.deepEqual(middle(taken), [400, 320]);
  assert.equal(taken.suiteOrigin.pageId, 'B02');

  const walked = arrive(0.5);
  const moved = file({ meta: { ...OF_WALK }, markers: { k1: { ...walked.k1, bounds: { ...walked.k1.bounds, x: walked.k1.bounds.x + 100 } } } });
  moved.move();
  const kept = arrive(0.4, 'B02', moved.markers(), () => true).k1;
  assert.deepEqual(middle(kept), [400, 400]);
  // Plot's own spot is remembered, so the move goes back to Plot as a change.
  assert.deepEqual([kept.suiteOrigin.pageId, kept.suiteOrigin.x, kept.suiteOrigin.center], ['B02', 0.4, { x: 400, y: 320 }]);
});

test('a device the field moved stays as far from Plot\u2019s spot when Plot moves the plan', () => {
  const [k1] = Object.values(arrive(0.5, 'B02'));
  const one = file({ markers: { k1: { ...k1, bounds: { ...k1.bounds, x: k1.bounds.x + 100 } } }, meta: { [PLOT_JOB_META]: { jobId: 'job-1', pages: [{ pageNumber: 1, walk: { ...BOX, box: { x: 0, y: 0, width: 1, height: 1 } }, page: PAGE }] } } });
  one.move();
  const now = one.markers().k1;
  assert.deepEqual([middle(now), now.suiteOrigin.center, now.suiteOrigin.x, now.suiteOrigin.y], [[400, 400], { x: 350, y: 400 }, 0.35, 0.5]);
});

const pdf = async (pages = 1) => {
  const doc = await PDFDocument.create();
  for (let n = 0; n < pages; n += 1) doc.addPage([100 + n, 100]);
  return new Blob([await doc.save()]);
};
const brought = (id, name, ids, more = {}) => ({ id, name, file_path: id, markupJobs: [], markPages: {}, plotJob: null, markers: Object.fromEntries(ids.map((one) => [one, { suiteId: one, pageNumber: 1, suiteWalkBaseline: {} }])), ...more });
async function placeOf(files, sheets) {
  const place = await openJobSheets({
    supabase: null, projectId: null, jobId: 'job-1', jobName: 'Every mark', files, sure: true,
    readMarks: async (id) => files.find((one) => one.id === id), readFile: async () => pdf(),
    sheets: sheets.map(([name, floor]) => ({ name, floor })),
  });
  return Promise.all(sheets.map(async ([, floor]) => (await place(floor, await pdf())).document?.id || null));
}
const on = (...ids) => ({ nodes: ids.map((id) => ({ suite_device_id: id })) });
const marks = (...ids) => ({ markups: ids.map((id) => ({ pageNumber: 1, mark: { id } })) });

test('a page with no devices takes the place of its walk file by its marks, then by its name', async () => {
  const files = [brought('w1', 'Oak St - Plans, page 1.pdf', ['a', 'b']), brought('w2', 'Oak St - Plans, page 2.pdf', [], { markPages: { m1: 1, m2: 1 } }), brought('w3', 'Oak St - Plans, page 3.pdf', []), brought('o', 'Elm St - Plans, page 4.pdf', [])];
  assert.deepEqual(await placeOf(files, [
    ['Every mark - B02 Plans, page 1.pdf', on('a', 'b')],
    ['Every mark - B03 Basement.pdf', marks('field-mark-m2:outline:1')],
    ['Every mark - B04 Plans, page 3.pdf', on()],
    ['Every mark - B05 Plans, page 4.pdf', on()],
  ]), ['w1', 'w2', 'w3', null]);
  // Nothing says which walk it was: the name alone takes nobody's file.
  assert.deepEqual(await placeOf([files[2]], [['Every mark - B04 Plans, page 3.pdf', on()], ['Every mark - A01 Cover.pdf', on()]]), [null, null]);
  assert.deepEqual(await placeOf([{ ...files[1], plotJob: { jobId: 'job-2' } }], [['Every mark - B03 Basement.pdf', marks('field-mark-m1')]]), [null]);
});

// Plot draws a walk's mark in its own way: a turned box as four points, ink as outlines, a length with its reading.
const POINTS = [[0.2, 0.2], [0.4, 0.2], [0.4, 0.3], [0.2, 0.3]].map(([x, y]) => ({ x, y }));
function twice(own, copies) {
  const one = file({ objects: [own], meta: { [JOB_MARKUPS_META]: [{ jobId: 'walk-1', key: 'k', id: 'own', sourceId: 'm1', pageNumber: 1 }] } });
  let made = 0;
  const bring = () => importJobMarkups({ handle: one.handle, pageSize: () => PAGE, jobId: 'job-1', newId: () => `new-${made += 1}`,
    floor: { markups: copies.map((mark) => ({ pageNumber: 1, mark: { pageId: 'B02', shape: 'polygon', color: '#ff0000', style: { width: 2 }, points: POINTS, ...mark } })) } }).marks;
  return { ...one, bring };
}
const drawnBox = { id: 'own', type: 'Rect', left: 200, top: 160, width: 200, height: 80, stroke: '#ff0000', strokeWidth: 2, data: { id: 'own', measure: { kind: 'area' } } };

test('the walk\u2019s own mark stays when Plot\u2019s copy shows the same, its pieces and reading too', () => {
  const same = twice(drawnBox, [{ id: 'field-mark-m1' }, { id: 'field-mark-m1:reading', shape: 'text', text: '40 sq ft' }]);
  assert.equal(same.bring(), 0);
  assert.equal(same.bring(), 0);
  assert.deepEqual(same.objects(), [drawnBox]);
  const ink = { id: 'own', type: 'path', fill: '#ff0000', path: [['M', 200, 160], ['L', 400, 160], ['L', 400, 240], ['L', 200, 240], ['Z']], polygons: [[], []] };
  const half = (from, to) => [[from, 0.2], [to, 0.2], [to, 0.3], [from, 0.3]].map(([x, y]) => ({ x, y }));
  const pieces = twice(ink, [{ id: 'field-mark-m1', points: half(0.2, 0.28) }, { id: 'field-mark-m1:outline:1', points: half(0.3, 0.4) }]);
  assert.equal(pieces.bring(), 0);
  assert.deepEqual(pieces.objects(), [ink]);
});

test('a mark the designer moved, recolored or made thicker is Plot\u2019s', () => {
  for (const change of [{ points: POINTS.map(({ x, y }) => ({ x: x + 0.1, y })) }, { color: '#0000ff' }, { style: { width: 6 } }]) {
    const one = twice(drawnBox, [{ id: 'field-mark-m1', ...change }]);
    one.bring();
    assert.equal(one.objects().length, 1);
    assert.equal(one.objects()[0].id, 'own');
    assert.notDeepEqual(one.objects()[0], drawnBox);
  }
});

test("a page of a many-page walk file goes to its Plot sheet, and is off the walk's file after", async () => {
  const mark = (id, more = {}) => ({ id, type: 'Rect', left: 200, top: 100, width: 100, height: 60, scaleX: 1, scaleY: 1, data: { id }, ...more });
  const pages = { 1: { objects: [mark('one')] }, 2: { objects: [mark('two', { pageNumber: 2, layerId: 'wiring' }), mark('mine')] } };
  const scale = { ptPerUnit: 9, unit: 'ft', label: 'x' };
  const entry = (id, pageNumber) => ({ key: `k-${id}`, id, jobId: 'walk-1', pageNumber, page: PAGE, sourceId: `w-${id}` });
  const spot = (x, pageNumber) => ({ pageNumber, bounds: { x, y: 100, width: 20, height: 20 } });
  let markers = { a: { suiteId: 'cam', suiteWalkBaseline: { spot: { x: 210, y: 110 } }, answers: { ok: true }, ...spot(200, 2) }, b: { suiteId: 'other', suiteWalkBaseline: {}, ...spot(200, 1) } };
  let byPage = pages;
  const meta = {
    [JOB_MARKUPS_META]: [entry('one', 1), entry('two', 2), entry('gone', 2)], [MEASURE_SCALES_META_KEY]: { all: null, pages: { 2: scale } },
    annotationLayers: { layers: [{ id: 'default', name: 'Layer 1', visible: true }, { id: 'wiring', name: 'Wiring', visible: true }] },
  };
  let closed = 0;
  const walkFile = {
    getByPage: () => byPage, applyByPage: (next) => { byPage = next; }, getSurveyMarkers: () => markers, applySurveyMarkers: (next) => { markers = next; },
    getMeta: (key) => meta[key] ?? null, setMeta: (key, value) => { meta[key] = value; }, destroy: () => { closed += 1; },
  };
  const floor = { nodes: [{ suite_device_id: 'cam' }], markups: [{ mark: { id: 'field-mark-w-two:outline:1' } }] };
  const files = [{ id: 'plans', markPages: { 'w-one': 1, 'w-two': 2, 'w-gone': 2 }, markers, plotJob: null }];
  assert.deepEqual(walkPagesOf({ floors: [floor, { nodes: [] }], files }).get(floor), { documentId: 'plans', pageNumber: 2 });

  const made = file();
  const take = () => openWalkPages({ floors: [floor], files, openDoc: async () => walkFile, jobId: 'job-1' })({ floor, handle: made.handle, documentId: 'sheet', plotPages: sheet(), pageSize: () => PAGE });
  const leave = await take();
  assert.equal(byPage[2].objects.length, 2, 'still on the page until the sheet is saved');
  await leave();
  assert.deepEqual([byPage[1].objects.length, byPage[2].objects.length, Object.keys(markers).join()], [1, 0, 'b']);
  const [two, mine] = made.objects();
  assert.deepEqual([two.id, two.left, two.top, two.pageNumber, mine.id], ['two', 200, 250, 1, 'mine']);
  assert.equal(made.meta.annotationLayers.layers.find((layer) => layer.id === two.layerId).name, 'Wiring');
  const { a } = made.markers();
  assert.deepEqual([a.pageNumber, a.bounds.x, a.bounds.y, a.answers, a.suiteWalkBaseline.spot.x], [1, 200, 250, { ok: true }, 205]);
  assert.equal(metaScaleForPage(made.meta[MEASURE_SCALES_META_KEY], 1).ptPerUnit, 4.5);
  assert.deepEqual(made.meta[JOB_MARKUPS_META].map((one) => [one.sourceId, one.pageNumber]), [['w-two', 1], ['w-gone', 1]]);

  // The job again: nothing is there to take, and nothing comes twice.
  await (await take())();
  assert.deepEqual([made.objects().length, made.meta[JOB_MARKUPS_META].length, closed], [2, 2, 2]);
  // Another plan was put under the sheet in Plot: nothing says where a spot went, so it stays.
  assert.equal(await openWalkPages({ floors: [floor], files, openDoc: async () => walkFile, jobId: 'job-1' })({ floor, handle: file().handle, documentId: 'sheet', plotPages: sheet({ ...BOX, widthPt: 500, heightPt: 400 }), pageSize: () => PAGE }), null);
});

test('a cloud on a plan made smaller has smaller bumps, here and in the file that goes out, and comes back the same', () => {
  const frame = (width, height) => ({ page: PAGE, left: 0, top: 0, width, height });
  const step = stepOf({ from: frame(1000, 800), to: frame(500, 400) });
  const cloud = { ...drawnBox, data: { id: 'own', pdfCloudIntensity: 2 } };
  const small = moveMark(cloud, step);
  assert.deepEqual([small.data.pdfCloudIntensity, small.data.pdfCloudUnitScale], [2, 0.5]);
  assert.equal(moveMark(small, step).data.pdfCloudUnitScale, 0.25);
  assert.equal(moveMark(drawnBox, step).data.pdfCloudUnitScale, undefined, 'a plain box has no bumps');
  const [out] = surveyMarkups([small], { pageId: 'p', page: PAGE });
  assert.deepEqual([out.shape, out.style.cloud, out.style.cloudUnit], ['cloud', 2, 0.5]);
  assert.equal(surveyMarkups([cloud], { pageId: 'p', page: PAGE })[0].style.cloudUnit, undefined);
  let byPage = {}; const meta = {};
  importJobMarkups({
    handle: { getByPage: () => byPage, applyByPage: (next) => { byPage = next; }, getMeta: (key) => meta[key] || null, setMeta: (key, value) => { meta[key] = value; } },
    floor: { markups: [{ pageNumber: 1, mark: { ...out, id: 'q', pageId: 'p' } }] }, pageSize: () => PAGE, jobId: 'job-1', newId: () => 'new-1',
  });
  assert.equal(byPage[1].objects[0].data.pdfCloudUnitScale, 0.5);
});
