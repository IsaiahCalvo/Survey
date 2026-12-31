// A drawing of a walk or Plot job in Survey's Archive between two sends (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arrivalWords, bringFromArchive } from '../src/suite/suiteArrival.js';
import { readReturnDocuments } from '../src/suite/plotReturn.js';
import { deletedJobDevices } from '../src/suite/walkSheets.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { PLOT_JOB_META } from '../src/suite/walkthruHandoff.js';

/** `docs`: id -> { name, archivedAt, group, user, project, devices, job, sent }. The filters are the database's own. */
function store(docs) {
  const rows = Object.entries(docs).map(([id, doc], index) => ({
    id, name: doc.name || `${id}.pdf`, file_path: `${id}.pdf`, created_at: `2026-12-0${index + 1}T00:00:00Z`, user_id: doc.user || 'me', project_id: doc.project === undefined ? 'p' : doc.project,
    archived: false, superseded_by: null, user_archived_at: doc.archivedAt || null, archive_group_id: doc.group || null,
  }));
  const opened = [];
  const restored = [];
  const supabase = {
    from: (table) => {
      let list = table === 'documents' ? rows : table === 'annotation_snapshots' ? rows.map((row) => ({ document_id: row.id })) : [];
      const query = {
        select: () => query, limit: () => query, in: () => query,
        eq: (key, value) => { if (table === 'documents') list = list.filter((row) => row[key] === value); return query; },
        order: (key, { ascending }) => { list = [...list].sort((a, b) => (ascending ? 1 : -1) * a[key].localeCompare(b[key])); return query; },
        is: (key, value) => { list = list.filter((row) => row[key] === value); return query; },
        not: (key, _is, value) => { list = list.filter((row) => row[key] !== value); return query; },
        then: (done, failed) => Promise.resolve({ data: list, error: null }).then(done, failed),
      };
      return query;
    },
    rpc: async (name, { p_document_id: id }) => { assert.equal(name, 'restore_document'); restored.push(id); return { data: { ok: !docs[id].stuck }, error: null }; },
  };
  const openDoc = async (id) => {
    opened.push(id);
    const { devices = [], marks = [], pages = [], meta = {}, job, sent = {}, sentBy = null } = docs[id];
    return {
      getSurveyMarkers: () => Object.fromEntries(devices.map((suiteId) => [`${id}-${suiteId}`, { suiteId, note: { text: 'Crew' } }])), getByPage: () => ({}),
      getMeta: (key) => (key === PLOT_JOB_META && job ? { jobId: job, name: 'Hoboken', pages, devices: sent } : key === 'suite.sentAt' && sentBy ? { [sentBy]: '2026-12-30' } : key === JOB_MARKUPS_META && marks.length ? marks.map((markId) => ({ id: markId, sourceId: markId, jobId: 'w1', pageNumber: 1 })) : meta[key] ?? null),
    };
  };
  return { supabase, openDoc, opened, restored };
}
const walk = { source: 'Walkthru', walk: { id: 'w1', name: 'Harbor' }, floors: [{ name: 'Floor 1', nodes: [{ suite_device_id: 'cam-1' }, { suite_device_id: 'cam-2' }] }] };
const files = (...lists) => ({ files: lists.map((devices, i) => ({ id: `here-${i}`, name: `Here ${i}.pdf`, created_at: '2026-12-09T00:00:00Z', markupJobs: [], markers: Object.fromEntries(devices.map((suiteId) => [suiteId, { suiteId }])) })), linkedTemplates: new Map() });
const at = '2026-12-10T00:00:00Z';

test('a drawing in Archive comes back when its walk is sent again, with what the crew filled in', async () => {
  const s = store({ old: { archivedAt: at, devices: ['cam-1', 'cam-2'] }, other: { archivedAt: at, devices: ['cam-9'] } });
  const { here, names } = await bringFromArchive({ ...s, projectId: 'p', userId: 'me', walk, here: files(['cam-7']) });
  assert.deepEqual([s.restored, names], [['old'], ['old.pdf']]);
  assert.deepEqual(here.files.map((file) => file.id), ['here-0', 'old']);
  assert.equal(here.files[1].markers['old-cam-1'].note.text, 'Crew');
  assert.match(arrivalWords({ fromArchive: names, updated: 2, documents: [] }).text, /2 devices updated\. 1 drawing came back from Archive: old\.pdf\./);
});

test('a mark on a page that went on to a Sheet of its own does not keep that Sheet in Archive', async () => {
  const s = store({ sheet: { archivedAt: at, marks: ['m1'] } });
  const marked = { ...walk, floors: [{ name: 'Floor 1', nodes: [], markups: [{ pageNumber: 1, mark: { id: 'm1' } }] }] };
  const book = (wentPages) => { const here = files([]); Object.assign(here.files[0], { markPages: { m1: 1 }, wentPages }); return here; };
  await bringFromArchive({ ...s, projectId: 'p', userId: 'me', walk: marked, here: book(null) });
  assert.deepEqual(s.restored, [], 'the mark is on that page still');
  await bringFromArchive({ ...s, projectId: 'p', userId: 'me', walk: marked, here: book({ 1: { documentId: 'sheet' } }) });
  assert.deepEqual(s.restored, ['sheet']);
});

test('a page with nothing on it comes back from Archive under its older name', async () => {
  const bare = (source, floor) => ({ source, walk: { id: 'w1', name: 'Harbor' }, floors: [{ nodes: [], ...floor }] });
  const sheet = { archivedAt: at, name: 'Harbor - B02 Late.pdf', job: 'w1', pages: [{ pageNumber: 1, nativeId: 'S2' }], meta: { 'suite.plotWalkPage': 'walkthru:f1:0' } };
  const book = { archivedAt: at, name: 'Harbor - Late.pdf', meta: { 'suite.walkPages': { w1: { 1: 'f1:0' } } } };
  const back = async (doc, what, here = files([])) => { const s = store({ old: doc }); await bringFromArchive({ ...s, projectId: 'p', userId: 'me', walk: what, here }); return s.restored; };
  const walked = bare('Walkthru', { id: 'f1', name: 'Level 10', page_count: 1 });
  assert.deepEqual(await back(sheet, walked), ['old'], 'the walker renamed it, and Plot has it too');
  assert.deepEqual(await back(book, walked), ['old']);
  assert.deepEqual(await back(sheet, bare('Plot', { name: 'B02 Design', plotPages: [{ pageNumber: 1, nativeId: 'S2' }] })), ['old'], 'the designer renamed it');
  assert.deepEqual(await back(sheet, bare('Walkthru', { id: 'f2', name: 'Level 10', page_count: 1 })), [], 'another page');
  // The page is on a drawing here already, unless it went on from there.
  const here = files([]);
  here.files[0].walkPages = { w1: { 1: 'f1:0' } };
  assert.deepEqual(await back(sheet, walked, here), []);
  here.files[0].wentPages = { 1: { documentId: 'old' } };
  assert.deepEqual(await back(sheet, walked, here), ['old']);
});

test('one stays in Archive when its devices are on another drawing by now, or the walk has none of them', async () => {
  const s = store({ old: { archivedAt: at, devices: ['cam-1', 'cam-2'] } });
  const here = files(['cam-2']);
  assert.equal((await bringFromArchive({ ...s, projectId: 'p', userId: 'me', walk, here })).here, here);
  const dropped = { ...walk, floors: [{ name: 'Floor 1', nodes: [{ suite_device_id: 'cam-5' }] }] };
  await bringFromArchive({ ...s, projectId: 'p', userId: 'me', walk: dropped, here: files([]) });
  assert.deepEqual(s.restored, []);
});

test('the drawing of a page that is on none here comes back, though a device of it is on another page by now', async () => {
  const sheet = (n) => ({ archivedAt: at, devices: ['cam-1', 'cam-2'], job: 'j1', pages: [{ pageNumber: 1, nativeId: `S${n}` }] });
  const job = { source: 'Plot', walk: { id: 'j1', name: 'Harbor' }, floors: [{ name: 'B02 Lobby', nodes: walk.floors[0].nodes, plotPages: [{ pageNumber: 1, nativeId: 'S2' }] }] };
  const back = async (docs, here) => { const s = store(docs); await bringFromArchive({ ...s, projectId: 'p', userId: 'me', walk: job, here }); return s.restored; };
  const on = (nativeId) => { const here = files(['cam-2']); if (nativeId) here.files[0].plotJob = { jobId: 'j1', pages: [{ pageNumber: 1, nativeId }] }; return here; };
  assert.deepEqual(await back({ old: sheet(2) }, on('S3')), ['old']);
  assert.deepEqual(await back({ old: sheet(2) }, on('S2')), [], 'the page is here');
  assert.deepEqual(await back({ old: sheet(9) }, on('S3')), [], 'this send has no such page');
  assert.deepEqual(await back({ old: sheet(2) }, on(null)), [], 'the drawing here may be that very page');
  assert.deepEqual(await back({ first: sheet(2), second: sheet(2) }, on('S3')), ['second'], 'one of the two');
});

test('of two in Archive with the same devices the newest comes back; a colleague’s and an archived Project’s stay', async () => {
  const s = store({
    first: { archivedAt: at, devices: ['cam-1'] }, second: { archivedAt: at, devices: ['cam-1'] },
    theirs: { archivedAt: at, devices: ['cam-2'], user: 'you' }, ofProject: { archivedAt: at, devices: ['cam-2'], group: 'g' },
  });
  await bringFromArchive({ ...s, projectId: 'p', userId: 'me', walk, here: files([]) });
  assert.deepEqual(s.restored, ['second']);
  const stuck = store({ old: { archivedAt: at, devices: ['cam-1'], stuck: true } });
  assert.deepEqual((await bringFromArchive({ ...stuck, projectId: 'p', userId: 'me', walk, here: files([]) })).names, []);
});

test('another Plot job made from the same walk does not bring this job’s drawing back, nor keep it in Archive', async () => {
  const job = { ...walk, source: 'Plot', walk: { id: 'job-1', name: 'Hoboken' } };
  const s = store({ mine: { archivedAt: at, devices: ['cam-1'], job: 'job-1' }, copy: { archivedAt: at, devices: ['cam-2'], job: 'job-2' } });
  const here = files(['cam-1']);
  here.files[0].plotJob = { jobId: 'job-2' };
  await bringFromArchive({ ...s, projectId: 'p', userId: 'me', walk: job, here });
  assert.deepEqual(s.restored, ['mine']);
});

test('with no Project only what is named for the walk is opened', async () => {
  const s = store({ named: { name: 'Harbor - Yard.pdf', project: null, archivedAt: at, devices: ['cam-1'] }, tax: { name: 'Tax.pdf', project: null, archivedAt: at, devices: ['cam-2'] } });
  await bringFromArchive({ ...s, userId: 'me', walk, here: files([]) });
  assert.deepEqual([s.opened, s.restored], [['named'], ['named']]);
});

test('a whole Project sent back to Plot leaves out what is in Archive, and calls no device on it deleted', async () => {
  const s = store({
    b01: { job: 'job-1', devices: ['cam-1'], sent: { 'cam-1': ['C-1', 'b01'], 'cam-2': ['C-2', 'b01'], 'cam-3': ['C-3', 'b01'] } },
    b02: { job: 'job-1', archivedAt: at, devices: ['cam-2', 'cam-4'], sent: { 'cam-4': ['C-4', 'b02'] } },
  });
  const documents = await readReturnDocuments({ client: s.supabase, projectId: 'p', openDoc: s.openDoc });
  assert.deepEqual(documents.map((doc) => doc.documentId), ['b01']);
  assert.deepEqual([...deletedJobDevices(documents, 'job-1').keys()], ['cam-3']);
});

test('a page with nothing on it comes back by its whole title and the job that sent it', async () => {
  const job = { ...walk, floors: [...walk.floors, { name: 'Schedules', nodes: [] }] };
  const page = { archivedAt: at, sentBy: 'w1' };
  const s = store({
    old: { ...page, name: 'Harbor - G01 Schedules.pdf' }, longer: { ...page, name: 'Harbor - G06 Cable and other Schedules.pdf' },
    another: { ...page, name: 'Harbor - Schedules.pdf', sentBy: 'w9' },
  });
  const here = files(['cam-1', 'cam-2']);
  assert.deepEqual((await bringFromArchive({ ...s, projectId: 'p', userId: 'me', walk: job, here })).names, ['Harbor - G01 Schedules.pdf']);
  const live = { ...here, files: [...here.files, { id: 'new', name: 'Harbor - G01 Schedules.pdf', markers: {}, markupJobs: [] }] };
  assert.equal((await bringFromArchive({ ...s, projectId: 'p', userId: 'me', walk: job, here: live })).here, live, 'one is here already');
});

test('a drawing made here with nothing on it comes back from Archive by the page Plot says it started as', async () => {
  const job = { source: 'Plot', walk: { id: 'j1', name: 'Harbor' }, floors: [{ name: 'B02 Lobby', nodes: [], startedAs: 'old:1' }] };
  const s = store({ old: { archivedAt: at, name: 'Lobby.pdf' }, other: { archivedAt: at, name: 'Yard.pdf' } });
  assert.deepEqual((await bringFromArchive({ ...s, projectId: 'p', userId: 'me', walk: job, here: files() })).names, ['Lobby.pdf']);
});

test('an older send of what is in Archive is asked about before anything is restored', async () => {
  const s = store({ old: { archivedAt: at, devices: ['cam-1', 'cam-2'], sentBy: 'w1' } });
  const from = { ...s, projectId: 'p', userId: 'me', here: files([]) };
  const older = await bringFromArchive({ ...from, walk: { ...walk, sentAt: '2026-12-29T00:00:00Z' } });
  assert.deepEqual([older.older.map((file) => file.name), older.names, s.restored], [['old.pdf'], [], []]);
  assert.deepEqual((await bringFromArchive({ ...from, walk: { ...walk, sentAt: '2026-12-29T00:00:00Z' }, olderSaid: true })).names, ['old.pdf']);
  assert.equal((await bringFromArchive({ ...from, walk: { ...walk, sentAt: '2026-12-31T00:00:00Z' } })).older, undefined, 'a newer send comes in at once');
  const dashboard = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(dashboard, /if \(older\) return \{ older \};\s+const result = await send\(/);
  assert.match(dashboard, /return await olderIsFine\(pick\.walk, done\.older\) \? await inTurn\(\) : null;/);
});
