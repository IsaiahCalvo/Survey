// The crew's page changes and the hand-offs (KAL-1055): marks and devices are read and written on the stored PDF's own pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, degrees } from 'pdf-lib';
import * as Y from 'yjs';
import { bytesToPgHex, pgHexToBytes } from '../src/services/annotationCheckpointCore.js';
import { META_MAP, syncByPageToDoc } from '../src/services/annotationDocStore.js';
import { carryMarksToNewVersion } from '../src/services/documentVersionMarks.js';
import { asItWent, openOnSourcePages, ownPagesWords, pageRecordsForNewFile, pagesAreFromOutside, sentPagesValue } from '../src/suite/sourcePages.js';
import { rememberSurveyJob } from '../src/suite/sentJob.js';
import { openWalkSheets } from '../src/suite/walkSheets.js';
import { computeContentSha256 } from '../src/services/contentHash.js';
import { transformPageState } from '../src/utils/pageAnnotationReindex.js';
import { pageRecordsValue } from '../src/utils/pageRecords.js';
import { keyedAfterPageChange, movePageKeyedMeta } from '../src/utils/pageKeyedMeta.js';

const SIZE = { width: 1000, height: 600 };
const rect = (id, left, top) => ({ id, type: 'Rect', left, top, width: 40, height: 20, data: { id, type: 'rect' } });
const marker = (id, pageNumber, x, y) => ({ id, suiteId: id, pageNumber, bounds: { x, y, width: 20, height: 20 } });

function docWith({ byPage = {}, markers = {}, meta = {}, sha = 'sha-1' }) {
  const doc = { byPage, markers, meta };
  const raw = {
    getByPage: () => structuredClone(doc.byPage), applyByPage: (next) => { doc.byPage = structuredClone(next); },
    getSurveyMarkers: () => structuredClone(doc.markers), applySurveyMarkers: (next) => { doc.markers = structuredClone(next); },
    getMeta: (key) => structuredClone(doc.meta[key] ?? null), setMeta: (key, value) => { doc.meta[key] = structuredClone(value); },
    destroy() {},
  };
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { id: 'd', file_path: 'd.pdf', content_sha256: sha }, error: null }) };
  const asked = [];
  const open = openOnSourcePages(async () => raw, { supabase: { from: () => q }, pageSizesOf: async (row) => { asked.push(row.file_path); return () => SIZE; } });
  return { doc, raw, asked, open: () => open('d') };
}
const listOf = (pages, more = {}) => ({ pageRecords: { ...pageRecordsValue({ writer: 'crew', sha: 'sha-1', pages, rev: 'r1' }), ...more } });
const plain = (src) => ({ src, rot: 0, blank: null });

test('a drawing whose pages nobody changed is opened as it is', async () => {
  for (const meta of [{}, listOf([plain(1), plain(2)])]) {
    const { raw, asked, open } = docWith({ meta });
    assert.equal(await open(), raw);
    assert.equal(asked.length, 0);
  }
});

test('a list made for other bytes counts for nothing', async () => {
  const { raw, open } = docWith({ meta: listOf([{ ...plain(1), rot: 90 }]), sha: 'sha-2' });
  assert.equal(await open(), raw);
});

for (const delta of [90, -90, 180]) {
  test(`marks on a page turned ${delta} read as on the stored page, and what did not change is written back to the last digit`, async () => {
    const state = { annotationsByPage: { 1: { objects: [rect('box', 100.123, 50.456)] } }, surveyMarkers: { one: marker('one', 1, 300.1, 200.2) } };
    const turned = [Math.sign(delta) * 90, ...(delta === 180 ? [90] : [])].reduce(({ s, size }, step) => ({
      s: transformPageState(s, { type: 'rotate', page: 1, delta: step, pageSize: size }), size: { width: size.height, height: size.width },
    }), { s: state, size: SIZE }).s;
    const { doc, open } = docWith({ byPage: turned.annotationsByPage, markers: turned.surveyMarkers, meta: listOf([{ ...plain(1), rot: (delta + 360) % 360 }]) });
    const kept = structuredClone([doc.byPage, doc.markers]);
    const handle = await open();
    const [box] = handle.getByPage()[1].objects;
    assert.ok(Math.abs(box.left - 100.123) < 1e-6 && Math.abs(box.top - 50.456) < 1e-6);
    const { one } = handle.getSurveyMarkers();
    assert.ok(Math.abs(one.bounds.x - 300.1) < 1e-6 && Math.abs(one.bounds.y - 200.2) < 1e-6);
    handle.applyByPage(handle.getByPage());
    handle.applySurveyMarkers(handle.getSurveyMarkers());
    assert.deepEqual([doc.byPage, doc.markers], kept);
    // A device from the job lands where its page shows it now.
    handle.applySurveyMarkers({ ...handle.getSurveyMarkers(), two: marker('two', 1, 300.1, 200.2) });
    assert.ok(Math.abs(doc.markers.two.bounds.x - doc.markers.one.bounds.x) < 1e-6);
  });
}

test('moved, copied and blank pages: each page by its own number, the crew’s own pages stay as they are', async () => {
  const pages = [{ src: null, rot: 0, blank: { width: 612, height: 792 }, sheetId: 'b' }, plain(2), { ...plain(2), sheetId: 'c' }, plain(1)];
  const { doc, open } = docWith({
    meta: listOf(pages),
    byPage: { 1: { objects: [rect('memo', 1, 1)] }, 2: { objects: [rect('two', 2, 2)] }, 3: { objects: [rect('two-copy', 2, 2), rect('new', 9, 9)] }, 4: { objects: [rect('one', 3, 3)] } },
    markers: { a: marker('a', 4, 5, 5), spare: marker('spare', 1, 5, 5), copy: { ...marker('copy', 3, 6, 6), suiteId: 'b' }, b: marker('b', 2, 6, 6) },
  });
  const handle = await open();
  const byPage = handle.getByPage();
  assert.deepEqual(Object.entries(byPage).map(([page, { objects }]) => [page, objects.map((o) => o.id)]), [['1', ['one']], ['2', ['two']]]);
  assert.deepEqual(Object.values(handle.getSurveyMarkers()).map((m) => [m.id, m.pageNumber]), [['a', 1], ['b', 2]]);
  handle.applyByPage({ ...byPage, 1: { objects: [...byPage[1].objects, rect('from-plot', 7, 7)] } }, { onlyPages: ['1'] });
  assert.deepEqual(doc.byPage[4].objects.map((o) => o.id), ['one', 'from-plot']);
  assert.deepEqual([doc.byPage[1].objects.length, doc.byPage[3].objects.length], [1, 2]);
  handle.applySurveyMarkers({ a: marker('a', 1, 5, 5) });
  assert.deepEqual(Object.keys(doc.markers).sort(), ['a', 'copy', 'spare']);
  // Said in words: the memo and the spare on the blank page, and what is new on the copy.
  assert.deepEqual(handle.ownPages(), { pages: 2, marks: 2, markers: 2 });
});

test('something new on a page the crew took out brings that page back, last', async () => {
  const { doc, open } = docWith({ meta: listOf([plain(2)]), byPage: { 1: { objects: [rect('two', 2, 2)] } } });
  const handle = await open();
  handle.applySurveyMarkers({ x: marker('x', 1, 5, 5) });
  assert.deepEqual(doc.meta.pageRecords.pages.map((p) => p.src), [2, 1]);
  assert.equal(doc.meta.pageRecords.parent, 'r1');
  assert.equal(doc.markers.x.pageNumber, 2);
});

test('scales and places are read by the stored page and kept by the shown one', async () => {
  const { doc, open } = docWith({ meta: { ...listOf([plain(2), plain(1)]), suitePageLocations: { 1: { floor: 'Two' } }, measureScales: { all: null, pages: { 2: { label: 'one' } } } } });
  const handle = await open();
  assert.deepEqual(handle.getMeta('suitePageLocations'), { 2: { floor: 'Two' } });
  assert.deepEqual(handle.getMeta('measureScales').pages, { 1: { label: 'one' } });
  handle.setMeta('suitePageLocations', { 1: { floor: 'One' }, 2: { floor: 'Two' } });
  assert.deepEqual(doc.meta.suitePageLocations, { 1: { floor: 'Two' }, 2: { floor: 'One' } });
});

test('a job’s sheet sent again keeps the page list; a turned page that changed size has its marks laid again', async () => {
  const sizes = (...all) => (page) => all[page - 1] || null;
  const big = { width: 1000, height: 800 };
  const { pageRecords: value } = listOf([{ ...plain(1), rot: 90 }, plain(2)]);
  const same = pageRecordsForNewFile(value, { fromSha: 'sha-1', sha: 'sha-2', path: 'n.pdf', oldSize: sizes(SIZE, SIZE), newSize: sizes(SIZE, SIZE, SIZE) });
  assert.deepEqual([same.base, same.pages.map((p) => p.src), same.turnedFrom], [{ sha: 'sha-2', path: 'n.pdf' }, [1, 2, 3], undefined]);
  assert.equal(pageRecordsForNewFile(value, { fromSha: 'other', sha: 'x', oldSize: sizes(SIZE, SIZE), newSize: sizes(SIZE) }), null);
  const fewer = pageRecordsForNewFile(value, { fromSha: 'sha-1', sha: 'sha-2', oldSize: sizes(SIZE, SIZE), newSize: sizes(big) });
  assert.deepEqual(fewer.pages[1].blank, SIZE);
  assert.deepEqual(fewer.turnedFrom, { 1: SIZE });

  const turned = transformPageState({ surveyMarkers: { one: marker('one', 1, 300, 200) } }, { type: 'rotate', page: 1, delta: 90, pageSize: SIZE });
  const { doc, raw } = docWith({ markers: turned.surveyMarkers, meta: { pageRecords: fewer } });
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { id: 'd', file_path: 'n.pdf', content_sha256: 'sha-2' }, error: null }) };
  const handle = await openOnSourcePages(async () => raw, { supabase: { from: () => q }, pageSizesOf: async () => sizes(big) })('d');
  assert.equal(doc.meta.pageRecords.turnedFrom, undefined);
  assert.equal(doc.markers.one.bounds.x, turned.surveyMarkers.one.bounds.x + 200);
  assert.ok(Math.abs(handle.getSurveyMarkers().one.bounds.y - 200) < 1e-6);
});

test('what stayed behind is said in words', () => {
  assert.equal(ownPagesWords([{ ownPages: null }, {}]), '');
  assert.equal(ownPagesWords([{ ownPages: { pages: 1, marks: 0, markers: 1 } }]), '1 device didn’t go to Plot: it is on a page added in Survey.');
  assert.equal(ownPagesWords([{ ownPages: { pages: 1, marks: 2, markers: 1 } }, { ownPages: { pages: 1, marks: 0, markers: 0 } }]), '1 device and 2 marks didn’t go to Plot: they are on pages added in Survey.');
});

test('a page’s scale and place follow it when pages change, and Undo brings them back', () => {
  const before = [plain(1), plain(2), plain(3)];
  const parked = new Map();
  assert.deepEqual(keyedAfterPageChange({ 1: 'a', 3: 'c' }, before, [plain(3), plain(1), { ...plain(1), sheetId: 'copy' }], parked), { 1: 'c', 2: 'a', 3: 'a' });
  assert.deepEqual(keyedAfterPageChange({}, [plain(2)], before, parked), { 1: 'a', 3: 'c' });
  const meta = { measureScales: { all: 'x', pages: { 2: 's' } }, suitePageLocations: { 2: { floor: 'Two' } } };
  const seen = [];
  movePageKeyedMeta({ getMeta: (key) => meta[key], setMeta: (key, value) => { seen.push(key); meta[key] = value; }, before, after: [plain(2), plain(3)] });
  assert.deepEqual(meta, { measureScales: { all: 'x', pages: { 1: 's' } }, suitePageLocations: { 1: { floor: 'Two' } } });
  movePageKeyedMeta({ getMeta: (key) => meta[key], setMeta: (key) => { seen.push(key); }, before: [plain(2)], after: [plain(2), plain(3)] });
  assert.equal(seen.length, 2);
});

test('the page list goes with a job’s sheet in the same one write as its marks, and a retry writes the same', async () => {
  const doc = new Y.Doc();
  syncByPageToDoc(doc, { 1: { objects: [rect('a', 1, 2)] } });
  doc.getMap(META_MAP).set('pageRecords', listOf([{ ...plain(1), rot: 90 }]).pageRecords);
  const update = { document_id: 'old', seq: 1, data: bytesToPgHex(Y.encodeStateAsUpdate(doc)) };
  const carry = async (pagesFor) => {
    const written = [];
    const table = (rows) => { const q = { select: () => q, eq: () => q, gt: () => q, order: () => q, maybeSingle: async () => ({ data: null, error: null }), limit: async () => ({ data: rows.splice(0), error: null }) }; return q; };
    const client = { from: (name) => table(name === 'annotation_updates' ? [update] : []), rpc: async (_name, args) => { written.push(args); return { error: null }; } };
    await carryMarksToNewVersion({ client, fromDocumentId: 'old', toDocumentId: 'new', pagesFor });
    return written;
  };
  const listIn = ([{ p_data }]) => { const copy = new Y.Doc(); Y.applyUpdate(copy, pgHexToBytes(p_data)); return copy.getMap(META_MAP).get('pageRecords'); };
  const forNew = async (list) => ({ ...list, base: { sha: 'sha-2', path: null } });
  const written = await carry(forNew);
  assert.equal(listIn(written).base.sha, 'sha-2');
  assert.deepEqual(await carry(forNew), written);
  // A file the user edited outside may have its pages changed already: its list stays with the old bytes.
  assert.equal(listIn(await carry()).base.sha, 'sha-1');
});

// A drawing that started in Survey goes out as it looks, so the other app counts the pages as they went.
const blankPage = { src: null, rot: 0, blank: { width: 612, height: 792 }, sheetId: 'b' };
const sent = (pages, sha = 'sha-1') => ({ 'suite.sentPages': { sha, pages } });

test('what is kept of the pages that went: nothing when they are the stored ones or the list is for other bytes', () => {
  const { pageRecords } = listOf([blankPage, { ...plain(1), rot: 90 }]);
  assert.equal(sentPagesValue(pageRecords, 'sha-1').pages.length, 2);
  assert.deepEqual(sentPagesValue(pageRecords, 'sha-2'), { sha: 'sha-2', pages: null });
  assert.deepEqual(sentPagesValue(listOf([plain(1), plain(2)]).pageRecords, 'sha-1'), { sha: 'sha-1', pages: null });
  assert.deepEqual(sentPagesValue(null, 'sha-1'), { sha: 'sha-1', pages: null });
});

test('a drawing goes out on its own pages only when another app knows them', () => {
  const with_ = (meta) => pagesAreFromOutside({ getMeta: (key) => meta[key] ?? null });
  assert.equal(with_({}), false);
  assert.equal(with_({ 'suite.walkDevices': { w: { a: ['A'] } } }), true);
  assert.equal(with_({ 'suite.walkDevices': { w: { a: ['A'] } }, ...sent(null) }), false);
  assert.equal(with_({ 'suite.plotJob': { jobId: 'j' }, ...sent(null) }), true);
});

test('pages changed before a send are the other app’s own; only a change since is worked out', async () => {
  const pages = [blankPage, { ...plain(1), rot: 90 }, plain(2)];
  const same = docWith({ meta: { ...listOf(pages), ...sent(pages) } });
  assert.equal(await same.open(), same.raw);

  // Since the send the crew moved page 2 first and turned page 1 once more.
  const { doc, open } = docWith({
    meta: { ...listOf([plain(2), blankPage, { ...plain(1), rot: 180 }]), ...sent(pages) },
    byPage: { 1: { objects: [rect('two', 2, 2)] }, 2: { objects: [rect('memo', 4, 4)] }, 3: { objects: [rect('one', 100, 50)] } },
    markers: { b: marker('b', 1, 6, 6), a: marker('a', 3, 100, 50) },
  });
  const handle = await open();
  const byPage = handle.getByPage();
  assert.deepEqual([byPage[3].objects[0].id, byPage[1].objects[0].id, byPage[2].objects[0].id], ['two', 'memo', 'one']);
  // Page 1 went out turned 90, so it is 600 wide there; turned 90 more is 1000 by 600 here.
  const [one] = byPage[2].objects;
  assert.ok(Math.abs(one.left + one.width / 2 - 60) < 1e-6 && Math.abs(one.top + one.height / 2 - (1000 - 120)) < 1e-6);
  assert.equal(handle.getSurveyMarkers().b.pageNumber, 3);
  const kept = structuredClone([doc.byPage, doc.markers]);
  handle.applyByPage(handle.getByPage());
  handle.applySurveyMarkers({ ...handle.getSurveyMarkers(), c: marker('c', 2, 0, 0) });
  assert.equal(doc.markers.c.pageNumber, 3);
  delete doc.markers.c;
  assert.deepEqual([doc.byPage, doc.markers], kept);
});

test('the sheet that comes back has the pages that went, and the crew’s changes since stay', () => {
  const sizes = (...all) => (page) => all[page - 1] || null;
  const pages = [blankPage, { ...plain(1), rot: 90 }];
  const { pageRecords } = listOf([{ ...plain(1), rot: 90 }, blankPage, { ...blankPage, sheetId: 'later' }]);
  const next = pageRecordsForNewFile(pageRecords, { fromSha: 'sha-1', sha: 'sha-2', oldSize: sizes(SIZE), newSize: sizes({ width: 612, height: 792 }, { width: 600, height: 1000 }), sent: sent(pages)['suite.sentPages'] });
  assert.deepEqual(next.pages.map(({ src, rot, blank }) => [src, rot, Boolean(blank)]), [[2, 0, false], [1, 0, false], [null, 0, true]]);
});

test('a send writes down its pages, and a drawing another app brought keeps that app’s', async () => {
  const pages = [blankPage, plain(1)];
  const packed = { manifest: { job: { suiteJobId: 'p' }, pages: [{ pageId: 'd:1', pageIndex: 0 }], items: [], annotations: [] }, markers: new Map(), objects: new Map(), sentPages: new Map([['d', { sha: 'sha-1', pages }]]) };
  for (const [meta, want] of [[listOf(pages), { sha: 'sha-1', pages, rotate: [0] }], [{ ...listOf(pages), 'suite.walkDevices': { w: { a: ['A'] } } }, undefined]]) {
    const { doc, raw } = docWith({ meta });
    await rememberSurveyJob({ packed, openDoc: async () => raw, shaOf: () => 'sha-1' });
    assert.deepEqual(doc.meta['suite.sentPages'], want);
  }
});

test('a walk of a drawing with changed pages comes back onto those pages, not the stored ones', async () => {
  const made = await PDFDocument.create();
  for (const width of [400, 500]) made.addPage([width, 300]).drawLine({ start: { x: 10, y: 10 }, end: { x: width - 20, y: 200 }, thickness: 2 });
  const stored = new Blob([await made.save()], { type: 'application/pdf' });
  const sha = await computeContentSha256(new Uint8Array(await stored.arrayBuffer()));
  const sentPages = { sha, pages: [{ ...plain(2), rot: 90 }, plain(1)] };
  const shape = async (blob) => (await PDFDocument.load(await blob.arrayBuffer())).getPages().map((page) => [page.getWidth(), page.getRotation().angle]);
  const went = await asItWent(stored, sentPages);
  assert.deepEqual(await shape(went), [[500, 90], [400, 0]]);
  assert.equal(await asItWent(stored, { ...sentPages, sha: 'other' }), stored);

  const one = await PDFDocument.create();
  const [page] = await one.copyPages(await PDFDocument.load(await went.arrayBuffer()), [0]);
  one.addPage(page).setRotation(degrees(90));
  const file = { id: 'd', name: 'Set.pdf', file_path: 'd.pdf', markers: { a: marker('a', 1, 5, 5) }, plotJob: null, walkDevices: { p: { a: ['A', 'd:1', 'a'] } }, sentPages };
  const place = openWalkSheets({ files: [file], readFile: async () => stored });
  const node = { id: 'n', suite_device_id: 'a', page_index: 0, x_pct: 0.5, y_pct: 0.5 };
  const [part, ...more] = await place({ floor: { id: 'f', name: 'Set', cameFrom: { app: 'survey', jobId: 'p', nativeId: 'd:1' } }, name: 'Set.pdf', blob: new Blob([await one.save()]), nodes: [node], pageLocations: [] });
  assert.equal(more.length, 0);
  assert.deepEqual([part.same, part.document.id, part.nodes[0].page_index], [true, 'd', 0]);
  assert.deepEqual((await shape(part.blob))[0], [500, 90]);
});
