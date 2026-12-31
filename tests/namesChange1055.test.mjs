// A job, its Sheets or a drawing gets another name between two sends (KAL-1055).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { openJobSheets } from '../src/suite/jobSheets.js';
import { readProjectFiles } from '../src/suite/suiteArrival.js';
import { PLOT_JOB_META } from '../src/suite/walkthruHandoff.js';
import { openWalkSheets } from '../src/suite/walkSheets.js';

const pdf = async (text) => {
  const doc = await PDFDocument.create();
  doc.addPage([600, 400]).drawText(text);
  return new Blob([await doc.save()], { type: 'application/pdf' });
};
const devices = (ids) => Object.fromEntries(ids.map((suiteId) => [suiteId, { suiteId, suiteOrigin: { pageId: 'B01' } }]));
/** A file as an earlier send left it: `sent` is what the job called it. */
const file = (id, name, { sent = name, job = 'Old', jobId = 'job-1', ids = [] } = {}) => ({
  id, name, file_path: `${id}.pdf`, markers: devices(ids), markupJobs: [], filedAs: sent, plotJob: { jobId, name: job },
});
const sheet = (name, ids = []) => ({ name, floor: { name, nodes: ids.map((id) => ({ suite_device_id: id })) } });
const openWith = (files, sheets, { jobName = 'New', stored = {} } = {}) => openJobSheets({
  supabase: null, projectId: null, files, jobId: 'job-1', jobName, sheets,
  readFile: async (path) => stored[path] || null, readMarks: async (id) => files.find((one) => one.id === id),
});
const whereTo = async (files, sheets, more) => {
  const find = await openWith(files, sheets, more);
  return Promise.all(sheets.map(async ({ floor }) => (await find(floor, await pdf('x'))).document?.id ?? null));
};

test('a renamed job finds every sheet, with devices or not, and a sheet put in ahead is new', async () => {
  const files = [file('cover', 'Old - A01 Cover Page.pdf'), file('one', 'Old - B01 First Floor.pdf', { ids: ['c1', 'c2'] }), file('riser', 'Old - C01 Riser.pdf')];
  const sheets = [sheet('New - A01 Cover Page.pdf'), sheet('New - B01 Extra Plan.pdf'), sheet('New - B02 First Floor.pdf', ['c1', 'c2']), sheet('New - C01 Riser.pdf')];
  assert.deepEqual(await whereTo(files, sheets), ['cover', null, 'one', 'riser']);
  // Sent before the job wrote down what it called each file.
  const older = files.map((one) => ({ ...one, filedAs: null }));
  assert.deepEqual(await whereTo(older, sheets), ['cover', null, 'one', 'riser']);
});

test('two sheets that swap their titles go by their devices', async () => {
  const files = [file('one', 'Old - B01 First Floor.pdf', { ids: ['c1', 'c2'] }), file('two', 'Old - B02 Second Floor.pdf', { ids: ['c3', 'c4'] })];
  const sheets = [sheet('Old - B02 Third Floor.pdf', ['c1', 'c2']), sheet('Old - B03 First Floor.pdf', ['c3', 'c4'])];
  assert.deepEqual(await whereTo(files, sheets, { jobName: 'Old' }), ['one', 'two']);
});

test('two sheets with nothing on them that swap numbers and titles go by their page in the walk, else by their plan', async () => {
  const [one, two] = [file('one', 'Old - B01 First Floor.pdf'), file('two', 'Old - B02 Second Floor.pdf')];
  const [lower, upper] = [sheet('Old - B02 First Floor.pdf'), sheet('Old - B01 Second Floor.pdf')];
  const swapped = (here, there) => whereTo([{ ...one, ...here[0] }, { ...two, ...here[1] }],
    [{ ...upper, floor: { ...upper.floor, ...there[0] } }, { ...lower, floor: { ...lower.floor, ...there[1] } }].map((next, at) => ({ ...next, name: [one.name, two.name][at] })), { jobName: 'Old' });
  // B01 is now the page that was B02, and wears B01's old name.
  assert.deepEqual(await swapped([{ walkPage: 'p1' }, { walkPage: 'p2' }], [{ walkPage: 'p2' }, { walkPage: 'p1' }]), ['two', 'one']);
  assert.deepEqual(await swapped([{ planDrawn: 'd1' }, { planDrawn: 'd2' }], [{ drawn: 'd2' }, { drawn: 'd1' }]), ['two', 'one']);
  // The walk's page wins over the plan: that page got the other's plan.
  assert.deepEqual(await swapped([{ walkPage: 'p1', planDrawn: 'd1' }, { walkPage: 'p2', planDrawn: 'd2' }], [{ walkPage: 'p1', drawn: 'd2' }, { walkPage: 'p2', drawn: 'd1' }]), ['one', 'two']);
  // One plan on both tells nothing, and a file from before has no note: their names do.
  assert.deepEqual(await swapped([{ planDrawn: 'd' }, { planDrawn: 'd' }], [{ drawn: 'd' }, { drawn: 'd' }]), ['one', 'two']);
  assert.deepEqual(await swapped([{}, {}], [{ walkPage: 'p2', drawn: 'd2' }, { walkPage: 'p1', drawn: 'd1' }]), ['one', 'two']);
});

test('a Plot page with a new title and a new number goes by the name Plot keeps for it', async () => {
  const on = (one, nativeId) => ({ ...one, plotJob: { ...one.plotJob, pages: [{ pageNumber: 1, nativeId }] } });
  const as = (name, nativeId) => ({ name, floor: { name, plotPages: [{ pageNumber: 1, nativeId }] } });
  const files = [on(file('cable', 'Old - G06 Cable Schedule.pdf'), 'G6'), on(file('wifi', 'Old - G07 Wi-Fi Schedule, Camera Schedule.pdf'), 'G7')];
  const cover = as('Old - A01 Cover Page.pdf', 'A1');
  const later = as('Old - G06 Wi-Fi Schedule and other Schedules.pdf', 'G7');
  assert.deepEqual(await whereTo(files, [cover, later], { jobName: 'Old' }), [null, 'wifi']);
  // Its number is not taken for the page that had it before, when that one is all there is here.
  assert.deepEqual(await whereTo(files.slice(0, 1), [cover, later], { jobName: 'Old' }), [null, null]);
  // A page with the same title wins, and a file from before that has no note goes by its number.
  assert.deepEqual(await whereTo(files, [cover, as('Old - G07 Cable Schedule.pdf', 'G7')], { jobName: 'Old' }), [null, 'cable']);
  assert.deepEqual(await whereTo([file('cable', 'Old - G06 Cable Schedule.pdf')], [cover, later], { jobName: 'Old' }), [null, 'cable']);
});

test('a drawing the crew renamed is found, and keeps the crew’s name when it changed', async () => {
  const files = [file('cover', 'Crew cover.pdf', { sent: 'Old - A01 Cover Page.pdf' }), file('two', 'Old - B01 First Floor (2).pdf', { sent: 'Old - B01 First Floor.pdf' })];
  const sheets = [sheet('Old - A01 Cover Page.pdf'), sheet('Old - B01 First Floor.pdf')];
  const cover = await pdf('cover');
  const find = await openWith(files, sheets, { jobName: 'Old', stored: { 'cover.pdf': cover } });
  const same = await find(sheets[0].floor, cover);
  assert.deepEqual([same.document.id, same.same], ['cover', true]);
  const changed = await find(sheets[0].floor, await pdf('cover, revised'));
  assert.deepEqual([changed.document.id, changed.same, changed.keepName], ['cover', false, 'Crew cover.pdf']);
  // A number Survey put there for a name that was taken is not the crew's.
  const second = await find(sheets[1].floor, await pdf('plan'));
  assert.deepEqual([second.document.id, 'keepName' in second], ['two', false]);
});

test('another job’s files are not taken, whatever they are called', async () => {
  const files = [file('theirs', 'Theirs - B01 First Floor.pdf', { job: 'Theirs', jobId: 'job-2', ids: ['c1'] })];
  assert.deepEqual(await whereTo(files, [sheet('New - B01 First Floor.pdf', ['c1'])]), [null]);
});

const loose = (rows, replaced = []) => {
  const opened = [];
  const documents = rows.map(({ id, name, at }) => ({ id, name, file_path: `${id}.pdf`, created_at: at }));
  const from = (table) => {
    const query = { then: (done) => done({ data: table === 'documents' ? documents : documents.map(({ id }) => ({ document_id: id })), error: null }) };
    for (const key of ['select', 'in', 'order', 'limit', 'eq', 'is']) query[key] = () => query;
    query.not = () => ({ then: (done) => done({ data: replaced, error: null }) });
    return query;
  };
  const openDoc = async (id) => {
    opened.push(id);
    const { ids = [], jobId } = rows.find((row) => row.id === id);
    return { getSurveyMarkers: () => devices(ids), getMeta: (key) => (key === PLOT_JOB_META && jobId ? { jobId } : null) };
  };
  return { opened, read: async (walk) => (await readProjectFiles({ supabase: { from }, openDoc, loose: { userId: 'me', walk } })).files.map((one) => one.id) };
};
const walk = { source: 'Walkthru', walk: { id: 'w', name: 'Harbor' }, floors: [{ name: 'Floor 1', nodes: [{ suite_device_id: 'c1' }] }, { name: 'Floor 2', nodes: [{ suite_device_id: 'c2' }] }] };

test('with no Project, a drawing the crew renamed is found by when it came in', async () => {
  const day = '2026-12-01T10:0';
  const set = loose([
    { id: 'f1', name: 'Harbor - Floor 1.pdf', at: `${day}0:00Z`, ids: ['c1'] }, { id: 'f2', name: 'Crew plan.pdf', at: `${day}1:00Z`, ids: ['c2'] },
    { id: 'near', name: 'Lunch menu.pdf', at: `${day}5:00Z` }, { id: 'far', name: 'Roof.pdf', at: '2026-11-01T10:00:00Z' },
  ]);
  assert.deepEqual(await set.read(walk), ['f1', 'f2']);
  assert.ok(!set.opened.includes('far'));
  // The crew's drawing got a new version much later: its first one tells.
  const later = loose([{ id: 'f1', name: 'Harbor - Floor 1.pdf', at: `${day}0:00Z`, ids: ['c1'] }, { id: 'f2', name: 'Crew plan.pdf', at: '2026-12-20T10:00:00Z', ids: ['c2'] }],
    [{ id: 'f2-a', superseded_by: 'f2-b', created_at: `${day}1:00Z` }, { id: 'f2-b', superseded_by: 'f2', created_at: '2026-12-09T10:00:00Z' }]);
  assert.deepEqual(await later.read(walk), ['f1', 'f2']);
  // Its cover page has no device on it, so only the job's id on the file tells.
  const job = { source: 'Plot', walk: { id: 'job-1', name: 'Harbor' }, floors: [{ name: 'A01 Cover Page' }, { name: 'B01 Floor 1', nodes: [{ suite_device_id: 'c1' }] }] };
  const sheets = loose([{ id: 's1', name: 'Harbor - B01 Floor 1.pdf', at: `${day}0:00Z`, ids: ['c1'], jobId: 'job-1' }, { id: 's0', name: 'Crew cover.pdf', at: `${day}0:30Z`, jobId: 'job-1' }]);
  assert.deepEqual(await sheets.read(job), ['s1', 's0']);
});

test('with no Project, the first send looks at the newest few files only', async () => {
  const set = loose(Array.from({ length: 60 }, (_, i) => ({ id: `d${i}`, name: `Drawing ${i}.pdf`, at: '2026-12-01T10:00:00Z', ids: i === 3 ? ['c1', 'c2'] : [] })));
  assert.deepEqual(await set.read(walk), ['d3']);
  assert.equal(set.opened.length, 10);
});

test('a walk sent again finds a drawing the crew renamed, and a new version keeps their name', async () => {
  const name = 'Harbor - Floor 1.pdf';
  const was = await pdf('Floor 1');
  const now = await pdf('Floor 1, rev B');
  const place = async (one, blob, more = {}) => {
    const nodes = more.nodes ?? [{ suite_device_id: 'c1', page_index: 0 }];
    const [part] = await openWalkSheets({ files: [one], readFile: async () => was })({ floor: { id: 'fl', name: 'Floor 1' }, name: more.name || name, blob, nodes, pageLocations: [] });
    return [part.document?.id ?? null, Boolean(part.same), part.name];
  };
  const crew = { id: 'd1', name: 'Crew plan.pdf', filedAs: name, file_path: 'd1.pdf', markers: { c1: { suiteId: 'c1', pageNumber: 1 } }, markupJobs: [], plotJob: null };
  assert.deepEqual(await place(crew, was), ['d1', true, 'Crew plan.pdf']);
  assert.deepEqual(await place(crew, now), ['d1', false, 'Crew plan.pdf']);
  // With no device on it, the name it came with tells.
  assert.deepEqual(await place({ ...crew, markers: {} }, was, { nodes: [] }), ['d1', true, 'Crew plan.pdf']);
  // Nobody renamed it here, so it follows the walk's new name.
  assert.deepEqual(await place({ ...crew, name }, now, { name: 'Harbor - Ground floor.pdf' }), ['d1', false, 'Harbor - Ground floor.pdf']);
  // Sent before the name was written down: what is on it may be the crew's.
  assert.deepEqual(await place({ ...crew, filedAs: null }, now), ['d1', false, 'Crew plan.pdf']);
});
