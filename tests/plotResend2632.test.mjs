// A job sent again from Plot updates what Survey already holds (Survey #2632,
// Plot #956): the sheet replaces its same-named file as a new version, and each
// device marker takes Plot's new Tag, spot, note and description unless the
// field changed that value in Survey.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildWalkMarkers } from '../src/suite/walkthruHandoff.js';
import { matchJobSheets, openJobSheets } from '../src/suite/jobSheets.js';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';

const template = {
  id: 't1',
  entities: [{ id: 'e1', name: 'Existing', color: '#22c55e' }],
  modules: [{ id: 'm1', name: 'Security', categories: [{ id: 'c-cam', name: 'Camera', checklist: [] }] }],
};
const nodeTypes = [{ id: 'nt-cam', name: 'Camera' }];
const page = () => ({ width: 1224, height: 792, rotation: 0 });
const ids = () => { let n = 0; return () => `new-${++n}`; };
const jobNode = (over = {}) => ({
  id: 'native-1', suite_device_id: 'dev-1', node_type_id: 'nt-cam', page_index: 0,
  x_pct: 0.25, y_pct: 0.5, title: 'D-IC1', notes: 'Walk note.', origin_page_id: 'B02', ...over,
});
const send = (node, existing = {}) => buildWalkMarkers({
  nodes: [node], nodeTypes, template, moduleId: 'm1', categoryFor: { 'nt-cam': 'c-cam' },
  pageSize: page, existingMarkers: existing, newId: ids(),
});

test('a second send retags the same marker instead of adding one', () => {
  const first = send(jobNode()).markers;
  const again = send(jobNode({ title: 'D-IC1-B' }), first);
  assert.equal(again.updated, 1);
  assert.equal(again.added, 0);
  assert.equal(again.markers['new-1'].name, 'D-IC1-B');
});

test('a device moved in Plot moves in Survey while the marker sits where the job put it', () => {
  const first = send(jobNode()).markers;
  const was = first['new-1'].bounds;
  const again = send(jobNode({ x_pct: 0.75 }), first).markers['new-1'];
  assert.ok(again.bounds.x > was.x + 500, 'took Plot\'s new spot');
  assert.ok(Math.abs(again.suiteOrigin.center.x - (again.bounds.x + again.bounds.width / 2)) < 0.01, 'origin follows the new spot');
});

test('a marker moved in the field keeps its spot when Plot sends again', () => {
  const first = send(jobNode()).markers;
  const moved = { ...first['new-1'], bounds: { ...first['new-1'].bounds, x: first['new-1'].bounds.x + 40 } };
  const again = send(jobNode({ x_pct: 0.75 }), { 'new-1': moved }).markers['new-1'];
  assert.deepEqual(again.bounds, moved.bounds);
});

test('a note edited in Plot replaces the walk note Survey still shows (Plot #956)', () => {
  const first = send(jobNode()).markers;
  const again = send(jobNode({ notes: 'Walk note. Plot edit.' }), first).markers['new-1'];
  assert.equal(again.note.text, 'Walk note. Plot edit.');
  const third = send(jobNode({ notes: 'Third.' }), { 'new-1': again }).markers['new-1'];
  assert.equal(third.note.text, 'Third.');
});

test('a note changed in Survey stays when Plot sends a new one', () => {
  const first = send(jobNode()).markers;
  const fieldEdited = { ...first['new-1'], note: { text: 'Field: lens cracked.' } };
  const again = send(jobNode({ notes: 'Walk note. Plot edit.' }), { 'new-1': fieldEdited }).markers['new-1'];
  assert.equal(again.note.text, 'Field: lens cracked.');
});

test('a marker from before the note baseline keeps its note, as before', () => {
  const first = send(jobNode()).markers;
  const { note: _dropped, ...oldBaseline } = first['new-1'].suiteWalkBaseline;
  const legacy = { ...first['new-1'], suiteWalkBaseline: oldBaseline };
  const again = send(jobNode({ notes: 'Plot edit.' }), { 'new-1': legacy }).markers['new-1'];
  assert.equal(again.note.text, 'Walk note.');
});

test('a note cleared in Plot comes off the marker that still shows it (KAL-958)', () => {
  const first = send(jobNode()).markers;
  const { notes: _gone, ...noNote } = jobNode();
  const again = send(noNote, first).markers['new-1'];
  assert.equal(again.note.text, undefined);
  assert.equal(again.suiteWalkBaseline.note, '');
  // A new note from Plot after that arrives as usual.
  assert.equal(send(jobNode({ notes: 'Back again.' }), { 'new-1': again }).markers['new-1'].note.text, 'Back again.');
});

test('a note changed in Survey stays when Plot clears its own (KAL-958)', () => {
  const first = send(jobNode()).markers;
  const fieldEdited = { ...first['new-1'], note: { text: 'Field: lens cracked.' } };
  const { notes: _gone, ...noNote } = jobNode();
  assert.equal(send(noNote, { 'new-1': fieldEdited }).markers['new-1'].note.text, 'Field: lens cracked.');
});

test('a walk sent again with no note leaves the marker note alone (only job files clear it)', () => {
  const first = send(jobNode({ origin_page_id: null })).markers;
  const { notes: _gone, ...noNote } = jobNode({ origin_page_id: null });
  assert.equal(send(noNote, first).markers['new-1'].note.text, 'Walk note.');
});

test('a description changed in Plot reaches the marker unless Survey changed it', () => {
  const first = send(jobNode({ description: 'Old' })).markers;
  assert.equal(send(jobNode({ description: 'New' }), first).markers['new-1'].description, 'New');
  const edited = { ...first['new-1'], description: 'Field' };
  assert.equal(send(jobNode({ description: 'New' }), { 'new-1': edited }).markers['new-1'].description, 'Field');
});

// Plot's sheets as the Project files them.
const sheet = (name, nodes = []) => ({ name, floor: { nodes } });
const file = (id, name) => ({ id, name, file_path: `${id}.pdf` });
const pdf = async (text, day) => {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.addPage([600, 400]).drawText(text);
  // Plot stamps the time of the export into each PDF.
  doc.setCreationDate(new Date(day));
  doc.setModificationDate(new Date(day));
  return new Blob([await doc.save()], { type: 'application/pdf' });
};
const sheetsOf = ({ files, jobName = 'Chain', stored = {}, marks = {}, ...rest }) => {
  const q = { select: () => q, eq: () => q, is: () => q, order: async () => ({ data: files, error: null }) };
  return openJobSheets({
    supabase: { from: () => q }, projectId: 'p1', jobId: 'job-1', jobName,
    readFile: async (path) => stored[path] || null,
    readMarks: async (id) => ({ markers: {}, markupJobs: [], ...marks[id] }),
    ...rest,
  });
};
const onlyDates = [Date.UTC(2026, 11, 14), Date.UTC(2026, 11, 15)];

test('an unchanged sheet is reused though Plot wrote new dates in it; a changed one is a new version', async () => {
  const cover = sheet('Chain - A01 Cover Page.pdf');
  const plan = sheet('Chain - B02 Level 1.pdf');
  const find = await sheetsOf({
    sheets: [cover, plan],
    files: [file('d1', cover.name), file('d2', plan.name), file('d9', 'Other.pdf')],
    stored: { 'd1.pdf': await pdf('Cover', onlyDates[0]), 'd2.pdf': await pdf('D-IC1', onlyDates[0]) },
  });
  const again = await pdf('Cover', onlyDates[1]);
  assert.notDeepEqual(await again.bytes(), await (await pdf('Cover', onlyDates[0])).bytes(), 'the bytes do differ');
  const reused = await find(cover.floor, again);
  assert.deepEqual([reused.document.id, reused.same], ['d1', true]);
  const changed = await find(plan.floor, await pdf('D-IC1-B', onlyDates[1]));
  assert.deepEqual([changed.document.id, changed.same], ['d2', false]);
});

test('a sheet whose stored file cannot be read goes in as a new version, not a copy', async () => {
  const cover = sheet('Chain - A01 Cover Page.pdf');
  const plan = sheet('Chain - B02 Level 1.pdf');
  const find = await sheetsOf({ sheets: [cover, plan], files: [file('d1', cover.name)] });
  const out = await find(cover.floor, await pdf('Cover', onlyDates[1]));
  assert.deepEqual([out.document.id, out.same], ['d1', false]);
  assert.deepEqual(await find(plan.floor, await pdf('x', onlyDates[1])), { document: null, same: false });
});

test('sheets renumbered or retitled in Plot keep their files', () => {
  const files = ['A01 Cover Page', 'B01 First Floor Plan', 'B02 Second Floor Plan', 'G01 Schedules']
    .map((label) => file(label, `Chain - ${label}.pdf`));
  const names = ['A01 Cover Page', 'B01 Basement', 'B02 First Floor Plan', 'B03 Second Floor Plan', 'G01 Door Schedule']
    .map((label) => `Chain - ${label}.pdf`);
  const found = matchJobSheets(names, files, 'Chain');
  assert.deepEqual([...found].map(([name, f]) => [name.slice(8, -4), f.id]).sort(), [
    ['A01 Cover Page', 'A01 Cover Page'],
    ['B02 First Floor Plan', 'B01 First Floor Plan'],
    ['B03 Second Floor Plan', 'B02 Second Floor Plan'],
    ['G01 Door Schedule', 'G01 Schedules'],
  ]);
});

test('another job in the same Project never gives up its sheets', async () => {
  const cover = sheet('West - A01 Cover Page.pdf');
  const plan = sheet('West - B01 First Floor Plan.pdf', [{ suite_device_id: 'west-1' }]);
  const files = [file('e1', 'East - A01 Cover Page.pdf'), file('e2', 'East - B01 First Floor Plan.pdf')];
  const find = await sheetsOf({
    jobName: 'West', sheets: [cover, plan], files,
    marks: { e2: { markers: { m: { suiteId: 'east-1', suiteOrigin: { pageId: 'B01' } } } } },
  });
  assert.equal((await find(cover.floor, null)).document, null);
  assert.equal((await find(plan.floor, null)).document, null);
});

test('a job renamed in Plot is known by the devices on its sheets', async () => {
  const cover = sheet('Chain Two - A01 Cover Page.pdf');
  const plan = sheet('Chain Two - B01 First Floor Plan.pdf', [{ suite_device_id: 'dev-1' }]);
  const find = await sheetsOf({
    jobName: 'Chain Two', sheets: [cover, plan],
    files: [file('d1', 'Chain - A01 Cover Page.pdf'), file('d2', 'Chain - B01 First Floor Plan.pdf')],
    marks: { d2: { markers: { m: { suiteId: 'dev-1', suiteOrigin: { pageId: 'B01' } } } } },
  });
  assert.equal((await find(cover.floor, null)).document.id, 'd1');
  assert.equal((await find(plan.floor, null)).document.id, 'd2');
});

test('one drawing picked as a file never takes over a file of that name from elsewhere', async () => {
  const one = sheet('Site Plan.pdf', [{ suite_device_id: 'dev-1' }]);
  const files = [file('mine', 'Site Plan.pdf')];
  const picked = await sheetsOf({ jobName: 'Site Plan', sheets: [one], files });
  assert.equal((await picked(one.floor, null)).document, null);
  const known = { mine: { markers: { m: { suiteId: 'dev-1', suiteOrigin: { pageId: 'P01' } } } } };
  const again = await sheetsOf({ jobName: 'Site Plan', sheets: [one], files, marks: known });
  assert.equal((await again(one.floor, await pdf('x', onlyDates[0]))).document.id, 'mine');
  const sent = await sheetsOf({ jobName: 'Site Plan', sheets: [one], files, sure: true });
  assert.equal((await sent(one.floor, await pdf('x', onlyDates[0]))).document.id, 'mine');
});

test('two sheets with one title each keep their own file', async () => {
  const [a, b] = [sheet('Walk - Plan.pdf'), sheet('Walk - Plan.pdf')];
  const find = await sheetsOf({
    jobName: 'Walk', sheets: [a, b], files: [file('d2', 'Walk - Plan (2).pdf'), file('d1', 'Walk - Plan.pdf')],
  });
  const blob = await pdf('x', onlyDates[0]);
  assert.equal((await find(a.floor, blob)).document.id, 'd1');
  assert.equal((await find(b.floor, blob)).document.id, 'd2');
});

test('a marker moved in the field takes the new number of its sheet, so a send back still finds it', () => {
  const first = send(jobNode()).markers;
  const moved = { ...first['new-1'], bounds: { ...first['new-1'].bounds, x: first['new-1'].bounds.x + 40 } };
  const again = send(jobNode({ origin_page_id: 'B03' }), { 'new-1': moved }).markers['new-1'];
  assert.deepEqual(again.suiteOrigin, { ...moved.suiteOrigin, pageId: 'B03' });
  assert.deepEqual(again.bounds, moved.bounds);
});

test('a red line on a sheet Plot renumbered is not added a second time', () => {
  const meta = {};
  let byPage = {};
  const handle = {
    getByPage: () => byPage, getMeta: (key) => meta[key], setMeta: (key, value) => { meta[key] = value; },
    applyByPage: (next) => { byPage = next; },
  };
  let n = 0;
  const run = (pageId) => importJobMarkups({
    handle, jobId: 'job-1', newId: () => `mark-${++n}`, pageSize: page,
    floor: { markups: [{ pageNumber: 1, mark: { kind: 'markup', shape: 'line', id: 'L1', pageId, points: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }] } }] },
  });
  run('B01');
  run('B02');
  assert.equal(byPage[1].objects.length, 1);
  assert.deepEqual(meta['suite.jobMarkups'].map((entry) => entry.pageId), ['B02']);
});

test('every way a job comes in updates the sheets it already sent', () => {
  const src = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  // From a job file too: only "whose file is this one drawing" depends on the way in.
  assert.match(src, /const findSheet = here && !isWalk \? await openJobSheets\(/);
  // Every way in reads the Project first, so `here` is there; a walk's own job file goes through openWalkSheets (KAL-1005).
  assert.match(src, /place: here && isWalk \? openWalkSheets\(/);
  assert.match(src, /const arrival = await readArrival\(walk, project\);/);
  assert.match(src, /if \(same\) return replaced;/);
  assert.match(src, /replaceDocId: replaced\?\.id \|\| null/);
  assert.match(src, /archiveDocId: replaceDocId \|\| undefined/);
  // Same bytes back as the very file being replaced never archive it.
  assert.match(src, /if \(!archiveDocId \|\| archiveDocId === replacementId\) return;/);
});

test('#2631: Plot\'s sheet set under the walk\'s name is not counted as the walk\'s pages', async () => {
  const { resolveWalkPageSummary } = await import('../src/suite/projectWalks.js');
  const walk = { id: 'w1', name: 'Chain-1214D Walk', counts: { floors: 1, nodes: 6 } };
  const sheets = ['A01 Cover Page', 'A02 Legend', 'B02 Chain-1214D Walk, page 1 — Level 1', 'B03 Chain-1214D Walk, page 2 — Level 2', 'N01 Camera Schedule']
    .flatMap((title) => [
      { id: title, name: `Chain-1214D Walk - ${title}.pdf`, page_count: 1 },
      { id: `${title} (2)`, name: `Chain-1214D Walk - ${title} (2).pdf`, page_count: 1 },
    ]);
  const viaPlot = resolveWalkPageSummary({ walk, documents: sheets });
  assert.equal(viaPlot.pages, null);
  assert.equal(viaPlot.label, '1 drawing');
  // The walk's own file still gives its page count beside Plot's sheets.
  const both = resolveWalkPageSummary({ walk, documents: [...sheets, { id: 'own', name: 'Chain-1214D Walk.pdf', page_count: 2 }] });
  assert.equal(both.label, '2 pages');
});

test('a send to Plot reads only the current version of each sheet, so an old Tag never goes back (#2632)', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  const part = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
  const returned = await readFile(new URL('../src/suite/plotReturn.js', import.meta.url), 'utf8');
  assert.match(returned, /documentId \? query\.eq\('id', documentId\) : query\.is\('superseded_by', null\)/);
  assert.match(part('let query = supabase.from(\'documents\').select(\'id,name,file_path,content_sha256\')', 'await query'),
    /documentId \? query\.eq\('id', documentId\) : query\.is\('superseded_by', null\)/);
});

test('a set that is there twice still gives a renumbered sheet its newest file', () => {
  const files = ['new', 'old'].flatMap((set) => ['B01 First Floor Plan', 'G04 Cable Schedule 1 of 2'].map((label) => file(`${set}-${label.slice(0, 3)}`, `Chain - ${label}.pdf`)));
  const found = matchJobSheets(['Chain - B01 First Floor Plan.pdf', 'Chain - G05 Cable Schedule 1 of 2.pdf'], files, 'Chain');
  assert.deepEqual([...found.values()].map(({ id }) => id), ['new-B01', 'new-G04']);
});

test('a list that got longer keeps each part it had, also when its number is taken twice', () => {
  const files = [file('a', 'Chain - G02 Racks 1 of 2.pdf'), file('b', 'Chain - G04 Racks 2 of 2.pdf'), file('old', 'Chain - G02 Racks.pdf')];
  const found = matchJobSheets(['Chain - G02 Racks 1 of 3.pdf', 'Chain - G03 Racks 2 of 3.pdf', 'Chain - G04 Racks 3 of 3.pdf'], files, 'Chain');
  assert.equal(found.get('Chain - G03 Racks 2 of 3.pdf')?.id, 'b');
  assert.equal(new Set([...found.values()].map(({ id }) => id)).size, found.size);
});
