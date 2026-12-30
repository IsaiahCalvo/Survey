// A job that starts in Survey and goes out more than once, with its pages changed in between (KAL-1055).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import * as Y from 'yjs';
import { bytesToPgHex, pgHexToBytes } from '../src/services/annotationCheckpointCore.js';
import { META_MAP, syncByPageToDoc } from '../src/services/annotationDocStore.js';
import { carryMarksToNewVersion } from '../src/services/documentVersionMarks.js';
import { takeCopyNames } from '../src/suite/copyNames.js';
import { jobToWalk } from '../src/suite/jobPackage.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { openJobSheets } from '../src/suite/jobSheets.js';
import { movePlan, openWalkPages } from '../src/suite/planMove.js';
import { rememberSurveyJob } from '../src/suite/sentJob.js';
import { pageNameOf, pageNamed, pagesAreFromOutside } from '../src/suite/sourcePages.js';
import { PLOT_JOB_META, WALK_DEVICES_META } from '../src/suite/walkthruHandoff.js';
import { pageRecordsValue } from '../src/utils/pageRecords.js';
import { SENT_PAGES_META } from '../src/utils/sentPages.js';

const clone = (value) => structuredClone(value);
const blank = { src: null, rot: 0, blank: { width: 612, height: 792 }, sheetId: 'made:here' };
const stored = (src, more = {}) => ({ src, rot: 0, blank: null, ...more });
function docOf({ objects = [], markers = {}, meta = {} } = {}) {
  const doc = { byPage: { 1: { objects } }, markers, meta: clone(meta) };
  doc.handle = {
    getByPage: () => doc.byPage, applyByPage: (next) => { doc.byPage = next; }, getSurveyMarkers: () => doc.markers, applySurveyMarkers: (next) => { doc.markers = next; },
    getMeta: (key) => clone(doc.meta[key] ?? null), setMeta: (key, value) => { doc.meta[key] = clone(value); }, destroy() {},
  };
  return doc;
}

test('a page keeps its name in a job file when pages move', () => {
  const sent = { sha: 's', pages: [blank, stored(2), stored(2, { sheetId: 'copy' }), stored(1)] };
  const names = [1, 2, 3, 4].map((page) => pageNameOf(sent, page));
  // A page id is "document:page", so a name holds no colon.
  assert.deepEqual(names, ['made.here', '2', 'copy', '1']);
  assert.deepEqual(names.map((name) => pageNamed(sent, name)), [1, 2, 3, 4]);
  assert.equal(pageNamed(sent, '3'), null);
  for (const asStored of [null, { sha: 's', pages: null }]) assert.deepEqual([pageNameOf(asStored, 3), pageNamed(asStored, '3'), pageNamed(asStored, 'copy')], ['3', 3, null]);
});

// The plan is half as big on Plot's sheet, from 100 across and 200 down. The page went out 1000 by 800, unturned, the first time.
const SHEET = { width: 1000, height: 800, rotation: 0 };
const WALK = { page: 'd:1', box: { x: 0.1, y: 0.25, width: 0.5, height: 0.5 }, widthPt: 1000, heightPt: 800, rotate: 0 };
/** Where a spot of the page as it first went is, once the page was turned clockwise. */
const turned = ({ x, y }, deg) => ({ 0: { x, y }, 90: { x: 800 - y, y: x }, 180: { x: 1000 - x, y: 800 - y }, 270: { x: y, y: 1000 - x } })[deg];
const sizeOf = (deg) => (deg % 180 ? { width: 800, height: 1000 } : { width: 1000, height: 800 });
const at = ({ x, y }) => ({ pageNumber: 1, bounds: { x: x - 10, y: y - 10, width: 20, height: 20 } });
const middle = ({ bounds }) => [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2];
const close = (a, b) => assert.ok(a.every((one, i) => Math.abs(one - b[i]) < 0.01), `${a} is not ${b}`);
const SPOTS = [{ x: 200, y: 100 }, { x: 700, y: 600 }];
const onSheet = ({ x, y }) => [100 + x / 2, 200 + y / 2];
const drawing = (deg, meta) => docOf({
  markers: Object.fromEntries(SPOTS.map((spot, i) => [`k${i}`, { id: `k${i}`, suiteId: `k${i}`, suiteWalkBaseline: {}, ...at(turned(spot, deg)) }])),
  meta: { [WALK_DEVICES_META]: { d: { k0: ['A', 'd:1'] } }, [JOB_MARKUPS_META]: [{ jobId: 'd', key: 'm', id: 'm', sourceId: 'm', pageNumber: 1, page: sizeOf(deg) }], ...meta },
});

for (const deg of [0, 90, 180, 270]) {
  test(`a page turned ${deg} since it first went lands on the plan Plot kept`, async () => {
    const doc = drawing(deg, { [SENT_PAGES_META]: { rotate: [deg] } });
    movePlan({ handle: doc.handle, plotPages: [{ pageNumber: 1, pageId: 'B02', walk: WALK }], pageSize: () => SHEET, jobId: 'job' });
    SPOTS.forEach((spot, i) => close(middle(doc.markers[`k${i}`]), onSheet(spot)));

    // The same for a page of a file with more pages: it goes to a sheet of its own.
    const old = drawing(deg, { [SENT_PAGES_META]: { rotate: [deg] } });
    const sheet = docOf();
    const floor = { nodes: SPOTS.map((_, i) => ({ suite_device_id: `k${i}` })) };
    const files = [{ id: 'set', markers: old.markers, markPages: {}, plotJob: null }];
    await openWalkPages({ floors: [floor], files, openDoc: async () => old.handle, jobId: 'job' })({ floor, handle: sheet.handle, documentId: 'sheet', plotPages: [{ pageNumber: 1, walk: WALK }], pageSize: () => SHEET });
    SPOTS.forEach((spot, i) => close(middle(sheet.markers[`k${i}`]), onSheet(spot)));
  });
}

test('an import says how its page was turned when nothing went out from here, and without a word nothing turns', () => {
  const imported = drawing(90, { [JOB_MARKUPS_META]: [{ jobId: 'd', key: 'm', id: 'm', pageNumber: 1, page: { ...sizeOf(90), rotation: 90 } }] });
  movePlan({ handle: imported.handle, plotPages: [{ pageNumber: 1, walk: WALK }], pageSize: () => SHEET, jobId: 'job' });
  close(middle(imported.markers.k0), onSheet(SPOTS[0]));
  const { rotate: _older, ...noWord } = WALK;
  const older = drawing(0, { [SENT_PAGES_META]: { rotate: [90] } });
  movePlan({ handle: older.handle, plotPages: [{ pageNumber: 1, walk: noWord }], pageSize: () => SHEET, jobId: 'job' });
  close(middle(older.markers.k0), onSheet(SPOTS[0]));
});

test('Plot’s word on the turn is read from the job file, and a wrong one is not', () => {
  const read = (rotate) => jobToWalk({ format: 'kalvoe.job', version: 1, sourceApp: 'plot', job: { suiteJobId: 'job', name: 'School' }, pages: [{ pageId: 'B02', file: 'pages/B02.pdf', pageIndex: 0, widthPt: 1000, heightPt: 800, plan: { box: {}, walk: { ...WALK, rotate } } }], items: [], annotations: [] })
    .floors[0].plotPages[0].walk;
  assert.deepEqual([read(0).rotate, read(270).rotate], [0, 270]);
  for (const wrong of [45, '90', null, undefined]) assert.equal('rotate' in read(wrong), false);
});

test('a second send counts the marks that went before by the new pages', async () => {
  const mark = (id, pageNumber) => ({ jobId: 'other', key: id, id, sourceId: id, pageNumber });
  const now = [stored(2), blank, stored(1, { rot: 90 })];
  const doc = docOf({ meta: {
    pageRecords: pageRecordsValue({ writer: 'crew', sha: 'sha-1', pages: now, rev: 'r2' }),
    [SENT_PAGES_META]: { sha: 'sha-1', pages: [stored(1), stored(2), stored(3)], rotate: [0, 0, 0] },
    [JOB_MARKUPS_META]: [mark('one', 1), mark('two', 2), mark('three', 3)],
  } });
  const packed = {
    manifest: { job: { suiteJobId: 'p' }, pages: [1, 2, 3].map((n) => ({ pageId: `d:${n}`, pageIndex: n - 1, rotation: n === 3 ? 90 : 0 })), items: [], annotations: [] },
    markers: new Map(), objects: new Map(), sentPages: new Map([['d', { sha: 'sha-1', pages: now }]]),
  };
  const send = () => rememberSurveyJob({ packed, openDoc: async () => doc.handle, shaOf: () => 'sha-1' });
  await send();
  assert.deepEqual(doc.meta[SENT_PAGES_META], { sha: 'sha-1', pages: now, rotate: [0, 0, 90] });
  // Page 3 was taken out: its mark is on no page now, so it is on none that is new either.
  const pagesNow = () => doc.meta[JOB_MARKUPS_META].map(({ id, pageNumber }) => [id, pageNumber]);
  assert.deepEqual(pagesNow(), [['one', 3], ['two', 1], ['three', 0]]);
  await send();
  assert.deepEqual(pagesNow(), [['one', 3], ['two', 1], ['three', 0]]);
});

test('a new version of the drawing keeps how its pages were turned, and nothing else of what went', async () => {
  const doc = new Y.Doc();
  syncByPageToDoc(doc, { 1: { objects: [{ id: 'a', type: 'Rect', left: 1, top: 1, width: 9, height: 9, data: { id: 'a', type: 'rect' } }] } });
  doc.getMap(META_MAP).set(SENT_PAGES_META, { sha: 'sha-1', pages: null, rotate: [90] });
  const update = { document_id: 'old', seq: 1, data: bytesToPgHex(Y.encodeStateAsUpdate(doc)) };
  const written = [];
  const table = (rows) => { const q = { select: () => q, eq: () => q, gt: () => q, order: () => q, maybeSingle: async () => ({ data: null, error: null }), limit: async () => ({ data: rows.splice(0), error: null }) }; return q; };
  const client = { from: (name) => table(name === 'annotation_updates' ? [update] : []), rpc: async (_name, args) => { written.push(args); return { error: null }; } };
  await carryMarksToNewVersion({ client, fromDocumentId: 'old', toDocumentId: 'new', pagesFor: async (list) => list });
  const copy = new Y.Doc();
  Y.applyUpdate(copy, pgHexToBytes(written[0].p_data));
  const kept = copy.getMap(META_MAP).get(SENT_PAGES_META);
  assert.deepEqual(kept, { rotate: [90] });
  // The pages of a job's sheet are still that job's own.
  assert.equal(pagesAreFromOutside({ getMeta: (key) => ({ [SENT_PAGES_META]: kept, [PLOT_JOB_META]: { jobId: 'j' } })[key] ?? null }), true);
});

test('two devices on a page copied in Survey take Plot’s names by their own ids', async () => {
  const from = { suiteId: 'x', suiteWalkBaseline: { from: 'node' } };
  const doc = docOf({ markers: { node: { id: 'node', ...from }, own: { id: 'own', ...from } } });
  const files = [{ id: 'd', markers: doc.markers }];
  await takeCopyNames({ source: 'Plot', floors: [{ nodes: [{ id: '1', suite_device_id: 'x' }, { id: '2', suite_device_id: 'x:own' }] }] }, files, async () => doc.handle);
  assert.deepEqual([doc.markers.node.suiteId, doc.markers.own.suiteId], ['x', 'x:own']);
});

test('Plot’s one sheet takes the place of a drawing only when the drawing had no more pages', async () => {
  const made = await PDFDocument.create();
  made.addPage([100, 100]);
  const pdf = new Blob([await made.save()]);
  const placed = async (sentPages) => {
    const markers = { a: { suiteId: 'a', pageNumber: 1, suiteWalkBaseline: {} }, b: { suiteId: 'b', pageNumber: 1, suiteWalkBaseline: {} } };
    const file = { id: 'd', name: 'Shop.pdf', file_path: 'd', markupJobs: [], markPages: {}, plotJob: null, walkDevices: { d: { a: ['A', 'd:1', 'a'], b: ['B', 'd:1', 'b'] } }, sentPages, markers };
    const floor = { nodes: [{ suite_device_id: 'a' }, { suite_device_id: 'b' }] };
    const place = await openJobSheets({ supabase: null, projectId: null, jobId: 'job', jobName: 'Shop', files: [file], sure: true, readMarks: async () => file, readFile: async () => pdf, sheets: [{ name: 'Shop - B01 Plan.pdf', floor }] });
    return (await place(floor, pdf)).document?.id ?? null;
  };
  assert.equal(await placed({ sha: 's', pages: null }), 'd');
  assert.equal(await placed({ sha: 's', pages: [stored(1), blank] }), null);
});
