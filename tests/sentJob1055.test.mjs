// A job that starts in Survey: Plot's sheets take the place of the drawings it was made from, each device once (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { takeCopyNames } from '../src/suite/copyNames.js';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { drawingShas, rememberSurveyJob } from '../src/suite/sentJob.js';
import { exportSurveyJob } from '../src/suite/surveyJobExport.js';
import { archivedProjects, keepLate, projectWithJob, readProjectFiles, refuseLocked } from '../src/suite/suiteArrival.js';
import { deletedJobDevices, deviceHomes, devicesGone } from '../src/suite/walkSheets.js';
import { PLOT_JOB_META, SENT_TO_PLOT_META, WALK_DEVICES_META, leftOutHere } from '../src/suite/walkthruHandoff.js';

const PAGE = { width: 1000, height: 500, rotation: 0 };
const marker = (id, more = {}) => ({ id, name: `Tag ${id}`, pageNumber: 1, bounds: { x: 90, y: 40, width: 20, height: 20 }, location: 'Lobby', building: 'Main', note: { text: 'Check the lens' }, ...more });
const line = (id) => ({ id, type: 'line', x1: 0, y1: 0, x2: 100, y2: 50, left: 100, top: 100, width: 100, height: 50, stroke: '#ff0000', strokeWidth: 2, data: { id, type: 'line' } });

function drawing(markers, objects = [], meta = {}) {
  const doc = { markers, byPage: { 1: { objects } }, meta, writes: 0 };
  doc.open = async () => ({
    getSurveyMarkers: () => doc.markers, applySurveyMarkers: (next) => { doc.markers = next; doc.writes += 1; },
    getByPage: () => doc.byPage, applyByPage: (next) => { doc.byPage = next; doc.writes += 1; },
    getMeta: (key) => doc.meta[key] ?? null, setMeta: (key, value) => { doc.meta[key] = value; doc.writes += 1; },
  });
  doc.file = (id) => ({ id, name: `${id}.pdf`, markers: doc.markers, plotJob: doc.meta[PLOT_JOB_META] || null, walkDevices: doc.meta[WALK_DEVICES_META] || null, sentToPlot: doc.meta[SENT_TO_PLOT_META] || null });
  return doc;
}
async function send(doc, { between = () => {} } = {}) {
  let packed = null;
  const blob = await exportSurveyJob({
    project: { id: 'project', name: 'Office' }, documents: [{ id: 'plan', name: 'Plan.pdf' }],
    readDocument: async () => ({ pdf: new Blob(['pdf']), markers: doc.markers, annotationsByPage: doc.byPage }),
    pageSizes: async () => (index) => (index === 1 ? PAGE : null), categoryOf: () => ({ categoryName: 'Camera' }), checklistLabelOf: () => '', onPacked: (made) => { packed = made; },
  });
  between();
  await rememberSurveyJob({ packed, openDoc: doc.open });
  return { packed, inFile: JSON.parse(await (await JSZip.loadAsync(await blob.arrayBuffer())).file('package.json').async('string')) };
}

test('a drawing keeps what went to Plot, so its devices are found as the ones Plot sends back', async () => {
  const doc = drawing({ a: marker('a') }, [line('red')]);
  const { packed, inFile } = await send(doc);
  assert.deepEqual(JSON.parse(JSON.stringify(packed.manifest)), inFile);
  const { suiteId, suiteWalkBaseline } = doc.markers.a;
  assert.equal(suiteId, 'a');
  assert.deepEqual([suiteWalkBaseline.name, suiteWalkBaseline.location, suiteWalkBaseline.building, suiteWalkBaseline.note, suiteWalkBaseline.from], ['Tag a', 'Lobby', 'Main', 'Check the lens', 'a']);
  assert.deepEqual(suiteWalkBaseline.spot, { page: 1, x: 100, y: 50 });
  assert.deepEqual(doc.meta[WALK_DEVICES_META], { project: { a: ['Tag a', 'plan:1', 'a'] } });
  assert.deepEqual(doc.meta[JOB_MARKUPS_META].map(({ id, sourceId, jobId, pageNumber }) => ({ id, sourceId, jobId, pageNumber })), [{ id: 'red', sourceId: 'red', jobId: 'project', pageNumber: 1 }]);
  assert.ok(doc.meta[JOB_MARKUPS_META][0].print);
  assert.equal(deviceHomes([doc.file('plan')], 'plots-own-id', { fromPlot: true }).get('a')?.key, 'a');

  const { writes } = doc;
  await send(doc);
  assert.equal(doc.writes, writes, 'sent again with nothing new, nothing is written');
});

test('what someone changes while the file goes up is not taken for what went', async () => {
  const doc = drawing({ a: marker('a') });
  await send(doc, { between: () => { doc.markers = { a: { ...doc.markers.a, name: 'New Tag' } }; } });
  assert.equal(doc.markers.a.name, 'New Tag');
  assert.equal(doc.markers.a.suiteWalkBaseline.name, 'Tag a');
});

test('a Plot sheet, and a device a walk or job brought, keep what they have', async () => {
  const sheet = drawing({ a: marker('a') }, [], { [PLOT_JOB_META]: { jobId: 'job' } });
  await send(sheet);
  assert.equal(sheet.writes, 0);
  const brought = { suiteId: 'x', suiteWalkBaseline: { name: 'C-1', from: 'node' } };
  const mixed = drawing({ a: marker('a', brought), b: marker('b') });
  await send(mixed);
  assert.deepEqual(mixed.markers.a.suiteWalkBaseline, brought.suiteWalkBaseline);
  assert.deepEqual(Object.keys(mixed.meta[WALK_DEVICES_META].project), ['b']);
});

test('one deleted after the send stays out of the job Plot makes of it', async () => {
  const doc = drawing({ a: marker('a'), b: marker('b') });
  await send(doc);
  const { a: _gone, ...left } = doc.markers;
  doc.markers = left;
  const gone = deletedJobDevices([doc.file('plan')], 'plots-own-id');
  assert.equal(leftOutHere(gone, 'a', 'plots-device'), true);
  assert.equal(leftOutHere(gone, 'b', 'plots-device'), false);
});

test("a send that can't be kept is still a send", async () => {
  const doc = drawing({ a: marker('a') });
  const { packed } = await send(doc);
  const { warn } = console;
  console.warn = () => {};
  try {
    await rememberSurveyJob({ packed, openDoc: async () => { throw new Error('read only'); } });
  } finally { console.warn = warn; }
});

test("the Tag Plot wrote for a device it has no Block for doesn't land on the device", async () => {
  const doc = drawing({ a: marker('a') });
  await send(doc);
  const handle = await doc.open();
  const words = (id) => ({ mark: { kind: 'markup', id: `field-mark-survey-marker:${id}`, pageId: 'B02', shape: 'text', points: [{ x: 0.1, y: 0.1 }], text: 'WS-1' }, pageNumber: 1 });
  const bring = (id) => importJobMarkups({ handle, floor: { markups: [words(id)] }, pageSize: () => PAGE, jobId: 'job', newId: () => `new-${id}` }).marks;
  assert.equal(bring('a'), 0);
  assert.equal(bring('someone-elses'), 1);
});

test("a copied device takes the name Plot has for it, and a walk sent again finds it", async () => {
  // Two nodes with one shared id: Plot calls the second "x:node-2".
  const from = (node, more) => marker(node, { suiteId: 'x', suiteWalkBaseline: { from: node }, ...more });
  const doc = drawing({ one: from('node-1'), two: from('node-2'), own: marker('own', { suiteId: 'y' }) });
  const files = [doc.file('plan')];
  const job = { source: 'Plot', floors: [{ nodes: [{ id: 'p1', suite_device_id: 'x' }, { id: 'p2', suite_device_id: 'x:node-2' }, { id: 'p3', suite_device_id: 'y:own' }] }] };
  await takeCopyNames(job, files, doc.open);
  assert.deepEqual(Object.values(doc.markers).map(({ suiteId }) => suiteId), ['x', 'x:node-2', 'y:own']);
  assert.deepEqual(files[0].markers, doc.markers);
  const { writes } = doc;
  await takeCopyNames(job, files, doc.open);
  assert.equal(doc.writes, writes);

  const walk = { source: 'Walkthru', floors: [{ nodes: [{ id: 'node-1', suite_device_id: 'x' }, { id: 'node-2', suite_device_id: 'x' }] }] };
  await takeCopyNames(walk, files, doc.open);
  assert.deepEqual(walk.floors[0].nodes.map((node) => node.suite_device_id), ['x', 'x:node-2']);
});

test("a device made in Survey is never called gone from a walk it was never in", async () => {
  const doc = drawing({ w: marker('w', { suiteId: 'x', suiteWalkBaseline: { name: 'C-1', from: 'node' } }), b: marker('b') });
  await send(doc);
  assert.ok(doc.markers.b.suiteWalkBaseline);
  const walk = { walk: { id: 'walk' }, floors: [{ nodes: [] }] };
  assert.deepEqual(devicesGone({ walk, files: [doc.file('plan')], touchedIds: ['plan'], isWalk: true }), ['Tag w']);
});

test('a copy deleted after the send stays out under the name Plot gives it', async () => {
  const doc = drawing({ a: marker('a', { suiteId: 'x' }), b: marker('b', { suiteId: 'x' }) });
  await send(doc);
  const { b: _gone, ...left } = doc.markers;
  doc.markers = left;
  const gone = deletedJobDevices([doc.file('plan')], 'plots-own-id');
  assert.equal(leftOutHere(gone, 'x:b', 'plots-device'), true);
  assert.equal(leftOutHere(gone, 'x', 'plots-device'), false);
});

test('a job file opened from Documents finds the one Project that has its drawings', async () => {
  const doc = drawing({ a: marker('a') });
  await send(doc);
  const other = drawing({ z: marker('z', { suiteId: 'z' }) });
  const docs = { plan: doc, stranger: other, copy: doc };
  const rows = [{ id: 'plan', name: 'Ground floor.pdf', project_id: 'p1' }, { id: 'stranger', name: 'Office - Ground floor.pdf', project_id: 'p2' }, { id: 'copy', name: 'Ground floor (2).pdf', project_id: 'p3' }];
  const opened = [];
  const ask = (projectIds, walk) => projectWithJob({
    projectIds, walk, openDoc: async (id) => { opened.push(id); return docs[id].open(); },
    supabase: { from: (table) => {
      const query = { select: () => query, eq: () => query, is: () => query, limit: () => query, in: (_column, ids) => { query.ids = ids; return query; },
        then: (done) => done({ data: table === 'documents' ? rows.filter((row) => query.ids.includes(row.project_id)) : table === 'annotation_snapshots' ? query.ids.map((id) => ({ document_id: id })) : [], error: null }) };
      return query;
    } },
  });
  const job = (name) => ({ source: 'Plot', walk: { id: 'plots-own-id', name: 'Office' }, floors: [{ name, nodes: [{ id: 'd', suite_device_id: 'a' }], markups: [] }] });
  assert.equal(await ask(['p1', 'p2'], job('B02 Ground floor')), 'p1');
  assert.equal(await ask(['p2'], job('Ground floor')), null, 'the same name with other devices is another job');
  assert.equal(await ask(['p1', 'p3'], job('Ground floor')), null, 'in two Projects, the person picks');
  assert.equal(await ask([], job('Ground floor')), null);
});

test('marks and devices a walk brought are listed as sent, so ones deleted since stay out', async () => {
  const doc = drawing({ a: marker('a', { suiteId: 'x', suiteWalkBaseline: { name: 'C-1', from: 'node' } }) }, [line('red')]);
  await send(doc);
  assert.deepEqual(Object.values(doc.meta[SENT_TO_PLOT_META]).flatMap((sent) => Object.keys(sent.devices || {})), ['x']);
  assert.deepEqual(doc.meta[JOB_MARKUPS_META].map(({ id }) => id), ['red']);
});

test('a job whose Project is in Archive finds it there, and only in the person\'s own Archive', async () => {
  const doc = drawing({ a: marker('a', { suiteId: 'x', suiteWalkBaseline: { name: 'C-1', from: 'd' } }) });
  const documents = [{ id: 'plan', name: 'Ground floor.pdf', project_id: 'p1', user_archived_at: '2026-12-30' }];
  const projects = [{ id: 'p1', name: 'Hill School', user_id: 'me', user_archived_at: '2026-12-30' }, { id: 'p2', name: 'Dock', user_id: 'me', user_archived_at: null }, { id: 'p3', name: 'Pier', user_id: 'other', user_archived_at: '2026-12-30' }];
  const supabase = { from: (table) => {
    let rows = { documents, projects }[table] || null;
    const query = { select: () => query, limit: () => query,
      eq: (column, value) => { if (rows && column !== 'archived') rows = rows.filter((row) => row[column] === value); return query; },
      in: (column, ids) => { rows = rows ? rows.filter((row) => ids.includes(row[column])) : ids.map((id) => ({ document_id: id })); return query; },
      is: (column) => { if (rows && column === 'user_archived_at') rows = rows.filter((row) => !row[column]); return query; },
      not: (column) => { rows = rows.filter((row) => row[column]); return query; },
      then: (done) => done({ data: rows, error: null }) };
    return query;
  } };
  const walk = { source: 'Plot', walk: { id: 'w', name: 'Office' }, floors: [{ name: 'Ground floor', nodes: [{ id: 'd', suite_device_id: 'x' }], markups: [] }] };
  const mine = await archivedProjects({ supabase, userId: 'me' });
  assert.deepEqual(mine.map(({ id }) => id), ['p1']);
  assert.deepEqual(await archivedProjects({ supabase, userId: 'me', id: 'p3' }), []);
  assert.deepEqual(await archivedProjects({ supabase, userId: null }), []);
  const ask = (more) => projectWithJob({ supabase, projectIds: ['p1'], openDoc: async () => doc.open(), walk, ...more });
  assert.equal(await ask(), null, 'nothing in use has it');
  assert.equal(await ask({ inArchive: true }), 'p1');
});

// The Project's documents, as much of the database as these reads ask for.
const projectOf = (rows) => ({ from: (table) => {
  let found = table === 'documents' ? rows.map((row) => ({ project_id: 'project', archived: false, user_archived_at: null, superseded_by: null, locked_at: null, user_id: 'me', content_sha256: `sha-${row.id}`, ...row })) : null;
  const query = { select: () => query, limit: () => query, order: () => query,
    eq: (column, value) => { found = found?.filter((row) => row[column] === value); return query; },
    in: (_column, ids) => { found = ids.map((id) => ({ document_id: id })); return query; },
    is: (column) => { found = found?.filter((row) => !row[column]); return query; },
    not: (column) => { found = found?.filter((row) => row[column]); return query; },
    then: (done) => done({ data: found, error: null }) };
  return query;
} });
const fromPlot = (nodes, marks = []) => ({ source: 'Plot', walk: { id: 'plots-own-id', name: 'Office' }, floors: [{ name: 'B02 Plan', nodes: nodes.map((id) => ({ id: `plot-${id}`, suite_device_id: id })), markups: marks.map((id) => ({ mark: { id: `field-mark-${id}` } })) }] });
async function arrives(docs, walk, rows = Object.keys(docs).map((id) => ({ id, name: `${id}.pdf` }))) {
  const supabase = projectOf(rows);
  const openDoc = async (id) => docs[id].open();
  const read = { supabase, projectId: 'project', openDoc };
  const { files, linkedTemplates } = await readProjectFiles(read);
  const packs = [];
  const pack = async (project, some) => {
    packs.push(some.map(({ id }) => id));
    let packed = null;
    await exportSurveyJob({
      project, documents: some, readDocument: async ({ id }) => ({ pdf: new Blob(['pdf']), markers: docs[id].markers, annotationsByPage: docs[id].byPage }),
      pageSizes: async () => (index) => (index === 1 ? PAGE : null), categoryOf: () => ({ categoryName: 'Camera' }), checklistLabelOf: () => '', onPacked: (made) => { packed = made; },
    });
    return packed;
  };
  const here = { files, linkedTemplates, gone: 'as it was' };
  return { packs, here, kept: await keepLate({ ...read, openAsItIs: openDoc, walk, here, pack }), refuse: () => refuseLocked({ supabase, projectId: 'project', userId: 'me', walk, here }) };
}

test('a drawing that was locked when it went to Plot is known as the one the job was made from', async () => {
  const doc = drawing({ a: marker('a'), b: marker('b'), later: marker('later') }, [line('red'), line('blue')]);
  const { packs, here, kept } = await arrives({ plan: doc }, fromPlot(['a', 'b'], ['red']));
  assert.deepEqual(packs, [['plan']]);
  assert.equal(kept.gone, here.gone);
  assert.deepEqual(doc.meta[WALK_DEVICES_META], { project: { a: ['Tag a', 'plan:1', 'a'], b: ['Tag b', 'plan:1', 'b'] } });
  assert.deepEqual(doc.meta[JOB_MARKUPS_META].map(({ id }) => id), ['red'], 'a mark made since is not taken for one that went');
  assert.equal(doc.markers.later.suiteWalkBaseline, undefined, 'nor a device');
  assert.equal(deviceHomes(kept.files, 'plots-own-id', { fromPlot: true }).get('b')?.key, 'b');
  // Plot has the say on the Tag and the spot. What the other words were is not known, so none of them is given up.
  assert.deepEqual(doc.markers.a.suiteWalkBaseline, { name: 'Tag a', spot: { page: 1, x: 100, y: 50 }, from: 'a' });

  const { writes } = doc;
  const again = await arrives({ plan: doc }, fromPlot(['a', 'b'], ['red']));
  assert.deepEqual([again.packs, doc.writes], [[], writes], 'the next time there is nothing to make up for');
});

test('devices added to a drawing that went before, and sent while it was locked, are added to what went', async () => {
  const doc = drawing({ a: marker('a') }, [line('red')]);
  await send(doc);
  doc.markers = { ...doc.markers, a: { ...doc.markers.a, name: 'New Tag' }, b: marker('b') };
  await arrives({ plan: doc }, fromPlot(['a', 'b'], ['red']));
  assert.deepEqual(Object.keys(doc.meta[WALK_DEVICES_META].project), ['a', 'b']);
  assert.equal(doc.markers.a.suiteWalkBaseline.name, 'Tag a', 'the first one keeps what it was when it went');
  assert.equal(doc.markers.b.suiteId, 'b');
});

test('nothing is written when two drawings hold the same device, on a Plot sheet, or for another job', async () => {
  const two = { one: drawing({ a: marker('a') }), two: drawing({ a: marker('a') }) };
  assert.deepEqual((await arrives(two, fromPlot(['a']))).packs, []);
  assert.deepEqual((await arrives({ sheet: drawing({ a: marker('a') }, [], { [PLOT_JOB_META]: { jobId: 'job' } }) }, fromPlot(['a']))).packs, []);
  assert.deepEqual((await arrives({ plan: drawing({ a: marker('a') }, [line('red')]) }, fromPlot(['z'], ['green']))).packs, []);
});

test('a drawing still locked when the job comes back stops it, though it could not keep what went', async () => {
  const locked = [{ id: 'plan', name: 'Plan.pdf', locked_at: '2026-12-30' }];
  const { refuse } = await arrives({ plan: drawing({ a: marker('a') }) }, fromPlot(['a']), locked);
  await assert.rejects(refuse, /“Plan.pdf” is locked, so nothing was added. Unlock it, then send this again./);
  const other = await arrives({ plan: drawing({ a: marker('a') }) }, fromPlot(['z']), locked);
  await other.refuse();
});

test('the files of a job of hundreds of drawings are asked for a hundred at a time', async () => {
  const ids = Array.from({ length: 250 }, (_, i) => `d${i}`);
  const asked = [];
  const db = { from: () => ({ select: () => ({ in: async (_column, some) => { asked.push(some.length); return { data: some.map((id) => ({ id, content_sha256: `sha-${id}` })), error: null }; } }) }) };
  const shas = await drawingShas(db, ids);
  assert.deepEqual([asked, shas.size, shas.get('d249')], [[100, 100, 50], 250, 'sha-d249']);
  // Not told: the rest of what went is still kept.
  assert.equal((await drawingShas({ from: () => ({ select: () => ({ in: async () => ({ data: null, error: new Error('no') }) }) }) }, ['a'])).size, 0);
});
