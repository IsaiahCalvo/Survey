// Someone duplicates a walk for a second visit and sends it to the same Project: the copy has the same devices, drawings
// and marks under ids of its own, and each is there once (KAL-1055).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { importReturnedMarkups } from '../src/suite/jobMarkupImport.js';
import { jobToWalk } from '../src/suite/jobPackage.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { readDrawnMarks } from '../src/suite/walkDrawnMarks.js';
import { buildWalkMarkers, stableId } from '../src/suite/walkthruHandoff.js';
import { deletedJobDevices, devicesGone, openWalkSheets } from '../src/suite/walkSheets.js';
import { suiteFieldsFromRowData } from '../src/survey/suiteMarkerFields.js';

const FIRST = '11111111-1111-4111-8111-111111111111';
const COPY = '22222222-2222-4222-8222-222222222222';
const INK = '33333333-3333-4333-8333-333333333333';
const TEMPLATE = { id: 't', entities: [], modules: [{ id: 'm1', name: 'Module', categories: [{ id: 'c1', name: 'Camera', checklist: [] }] }] };

const arrive = (nodeId, words, existing = {}, more = {}) => buildWalkMarkers({
  nodes: [{ id: nodeId, suite_device_id: 'cam', node_type_id: 'n1', page_index: 0, x_pct: 0.5, y_pct: 0.5, title: 'C-1', ...words }],
  nodeTypes: [{ id: 'n1', name: 'Camera' }], template: TEMPLATE, moduleId: 'm1', categoryFor: { n1: 'c1' },
  pageSize: () => ({ width: 612, height: 792, rotation: 0 }), existingMarkers: existing, newId: () => 'k1', now: 'now', fromWalkApp: true, ...more,
}).markers;
/** As it reads back once the file is saved. */
const saved = ({ k1 }) => ({ k1: { ...k1, suiteWalkBaseline: suiteFieldsFromRowData(k1).suiteWalkBaseline } });

test('the first walk sent again does not undo what the copy brought', () => {
  const first = saved(arrive('a', { location: 'Lobby', notes: 'Dim.' }));
  const both = saved(arrive('b', { location: 'Roof', notes: 'Dim.\nNow lit.' }, first));
  assert.deepEqual([both.k1.location, both.k1.note.text], ['Roof', 'Dim.\nNow lit.']);
  const again = saved(arrive('a', { location: 'Lobby', notes: 'Dim.' }, both));
  assert.deepEqual([again.k1.location, again.k1.note.text], ['Roof', 'Dim.\nNow lit.']);
  // And the copy after it, back and forth.
  const last = saved(arrive('b', { location: 'Roof', notes: 'Dim.\nNow lit.' }, again));
  assert.deepEqual([last.k1.location, last.k1.note.text], ['Roof', 'Dim.\nNow lit.']);
});

test('a word the first walk did change since still comes in', () => {
  const both = saved(arrive('b', { location: 'Roof' }, saved(arrive('a', { location: 'Lobby', wing: 'East' }))));
  const again = arrive('a', { location: 'Lobby', wing: 'North' }, both);
  assert.deepEqual([again.k1.location, again.k1.wing], ['Roof', 'North']);
});

const file = (id, name, markers, more = {}) => ({ id, name, file_path: id, plotJob: null, walkDevices: {}, markers, ...more });
const cam = (suiteId) => ({ suiteId, pageNumber: 1, suiteWalkBaseline: { from: `n-${suiteId}` } });

test('a device only the copy has is not named as gone when the first walk comes again', () => {
  const files = [file('f1', 'Walk - Level 1.pdf', { x: cam('cam'), y: cam('added') }, { walkDevices: { [FIRST]: { cam: ['C-1', 'P01'] }, [COPY]: { cam: ['C-1', 'P01'], added: ['C-2', 'P01'] } } })];
  const goneFrom = (id, ...ids) => devicesGone({ walk: { walk: { id }, floors: [{ nodes: ids.map((one) => ({ suite_device_id: one })) }] }, files, touchedIds: ['f1'], isWalk: true });
  assert.deepEqual(goneFrom(FIRST, 'cam'), []);
  assert.equal(goneFrom(COPY, 'cam').length, 1, 'the copy lost its own');
});

test('a device deleted here stays out when the copy brings it', () => {
  const files = [file('f1', 'Walk - Level 1.pdf', { x: cam('cam') }, { walkDevices: { [FIRST]: { cam: ['C-1', 'P01'], out: ['C-9', 'P01'] } } })];
  assert.deepEqual([...deletedJobDevices(files, COPY, { copiedFrom: FIRST }).keys()], ['out']);
  assert.equal(deletedJobDevices(files, COPY).size, 0, 'another walk is a walk of its own');
  assert.deepEqual([...deletedJobDevices(files, 'plots-job', { walkIds: [FIRST] }).keys()], ['out'], 'so does it when Plot’s job was made from the walk');
});

const pdf = async (width) => { const doc = await PDFDocument.create(); doc.addPage([width, 100]); return new Blob([await doc.save()]); };

test('the copy lands on the first walk\u2019s drawing, not on another one with that floor name', async () => {
  const files = [file('other', 'Old - Level 1.pdf', {}), file('f1', 'Walk - Level 1.pdf', { x: cam('cam') })];
  const blobs = { other: await pdf(50), f1: await pdf(200) };
  const on = async (copy, width = 200) => {
    const place = openWalkSheets({ files, copy, readFile: async (path) => blobs[path] });
    const parts = await place({ floor: { name: 'Level 1' }, name: 'Walk copy - Level 1.pdf', blob: await pdf(width), nodes: [], pageLocations: [] });
    return parts.map((part) => part.document?.id || null);
  };
  assert.deepEqual([await on(true), await on(false), await on(true, 300)], [['f1'], [null], [null]]);
});

test('the first walk\u2019s marks are not drawn again, and one deleted here stays out', async () => {
  const run = async (listed, objects) => {
    let byPage = { 1: { objects } };
    const meta = { [JOB_MARKUPS_META]: listed };
    const handle = { getByPage: () => byPage, applyByPage: (next) => { byPage = { ...byPage, ...next }; }, getMeta: (key) => meta[key] || null, setMeta: (key, value) => { meta[key] = value; } };
    const mark = (id) => ({ pageNumber: 1, mark: { id, pageId: 'f1', shape: 'rectangle', color: '#00ff00', style: { width: 2 }, points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.2 }] } });
    return (await importReturnedMarkups({ handle, pageSize: () => ({ width: 612, height: 792, rotation: 0 }), jobId: COPY, walkIds: [FIRST], newId: () => 'new', floor: { markups: [mark(INK), mark(await stableId('kalvoe-mark', FIRST, 'own'))] } })).marks;
  };
  const own = { id: 'own', type: 'rect', data: { id: 'own' } };
  const listed = [{ key: 'k', id: 'old', sourceId: INK, jobId: FIRST, pageNumber: 1 }];
  assert.equal(await run(listed, [own, { id: 'old', type: 'rect', data: { id: 'old' } }]), 0);
  assert.equal(await run(listed, [own]), 0, 'deleted here');
  assert.equal(await run([], [own]), 1, 'one that never came here is new');
});

test('a Plot job and its duplicate draw each mark once, and what the copy changed on one comes in', async () => {
  let [byPage, made] = [{ 1: { objects: [] } }, 0]; const meta = {};
  const handle = { getByPage: () => byPage, applyByPage: (next) => { byPage = next; }, getMeta: (key) => meta[key] ?? null, setMeta: (key, value) => { meta[key] = value; } };
  const mark = (id, color = '#ff0000') => ({ pageNumber: 1, mark: { kind: 'markup', shape: 'rectangle', pageId: 'B01', id, color, points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.3 }] } });
  const take = (jobId, ...markups) => importReturnedMarkups({ handle, pageSize: () => ({ width: 612, height: 792, rotation: 0 }), jobId, newId: () => `new-${made += 1}`, floor: { markups } });
  const [red, plain] = [`field-mark-${INK}`, 'shape-1'];
  assert.equal((await take('job-a', mark(red), mark(plain))).marks, 2);
  // An id that is only a count says nothing about another job's mark.
  assert.deepEqual(await take('job-b', mark(red)), { marks: 0, changed: 0, scales: 0 });
  assert.equal((await take('job-b', mark(red, '#00aa55'))).changed, 1);
  assert.equal(byPage[1].objects.length, 2);
  // The first job, sent again as it was, does not undo it.
  assert.deepEqual(await take('job-a', mark(red), mark(plain)), { marks: 0, changed: 0, scales: 0 });
  assert.equal((await take('job-c', mark(red, '#0000ff'))).changed, 1);
  assert.equal(byPage[1].objects.length, 2);
});

test('the first walk\u2019s id comes in the job file', () => {
  const walk = (copiedFrom) => jobToWalk({ sourceApp: 'walkthru', job: { suiteJobId: COPY, copiedFrom }, pages: [], items: [] }).walk;
  assert.equal(walk(FIRST).copiedFrom, FIRST);
  assert.equal('copiedFrom' in walk(undefined), false);
});

function database(walk, annotations) {
  const asked = [];
  const from = (table) => {
    const query = { select: (what) => { asked.push(what); return query; } };
    for (const step of ['eq', 'is', 'order']) query[step] = () => query;
    query.maybeSingle = async () => ({ data: walk, error: null });
    query.range = async () => ({ data: table === 'annotations' ? annotations : [], error: null });
    return query;
  };
  return { asked, schema: () => ({ from }) };
}

test('a mark of a copy goes by the first one\u2019s id, a second one of it by its own', async () => {
  const rows = [{ id: 'm1', copied_from: INK }, { id: 'm2', copied_from: INK }, { id: 'm3', copied_from: null }];
  const copied = database({ id: COPY, copied_from: FIRST }, rows);
  assert.deepEqual((await readDrawnMarks(copied, COPY)).map((mark) => mark.id), [INK, 'm2', 'm3']);
  const plain = database({ id: FIRST }, [{ id: 'm1' }]);
  assert.deepEqual((await readDrawnMarks(plain, FIRST)).map((mark) => mark.id), ['m1']);
  assert.equal(plain.asked.some((what) => what.includes('copied_from')), false, 'a database without the column is never asked for it');
});

test('a device deleted in the duplicate is named as gone, one it only never had is not', () => {
  const files = [file('f1', 'Walk - Level 1.pdf', { x: cam('cam'), y: cam('out'), z: cam('later') }, { walkDevices: { [FIRST]: { cam: ['C-1', 'P01'], out: ['C-2', 'P01'], later: ['C-3', 'P01'] } } })];
  const goneFrom = (gone) => devicesGone({ walk: { walk: { id: COPY, copiedFrom: FIRST, ...(gone ? { gone } : {}) }, floors: [{ nodes: [{ suite_device_id: 'cam' }] }] }, files, touchedIds: ['f1'], isWalk: true });
  assert.deepEqual(goneFrom(), []);
  assert.equal(goneFrom(['out']).length, 1);
});

test('two empty drawings with one name each find their own file again', async () => {
  const files = [file('one', 'Plans.pdf', {}), file('two', 'Plans.pdf', {})];
  const blobs = { one: await pdf(50), two: await pdf(200) };
  const on = async (width) => (await openWalkSheets({ files, readFile: async (path) => blobs[path] })({ floor: { name: 'Plans' }, name: 'Plans.pdf', blob: await pdf(width), nodes: [], pageLocations: [] })).map((part) => [part.document?.id, part.same]);
  assert.deepEqual([await on(50), await on(200)], [[['one', true]], [['two', true]]]);
});
