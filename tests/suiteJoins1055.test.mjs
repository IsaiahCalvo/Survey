// What the field does to a Plot job's devices reaches Plot and stays done
// (KAL-1055): a device deleted in Survey stays out when the job comes again and
// Plot is told, and a changed Building, Wing or Floor goes back.
import { buildNewTextCommitJSON } from '../src/utils/textEditCommit.js';
import test from 'node:test';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import assert from 'node:assert/strict';
import { jobPhotos, jobRecordings, jobToWalk, joinJobResults } from '../src/suite/jobPackage.js';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';
import { PLOT_JOB_META, SENT_TO_PLOT_META, WALK_DEVICES_META } from '../src/suite/walkthruHandoff.js';
import { buildPlotReturn, plotReturnManifest, readReturnDocuments, withFieldChanges } from '../src/suite/plotReturn.js';
import { deletedJobDevices, deviceHomes, drawingsGone, markDevicesGone, openWalkSheets, walkDrawingsGone } from '../src/suite/walkSheets.js';
import { connectWaiting } from '../src/suite/templateRule.js';
import { deviceKeys, JOB_MARKUPS_META, jobMarkupKey } from '../src/suite/jobReturn.js';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { openJobSheets } from '../src/suite/jobSheets.js';
import { arrivalWords, readProjectFiles, walkNoteOf } from '../src/suite/suiteArrival.js';
import { sharedChecklist } from '../src/suite/typicalChecklists.js';

const PAGE = { width: 1000, height: 500, rotation: 0 };
const page = (n) => ({ pageId: `B0${n}`, file: `pages/B0${n}.pdf`, pageIndex: n - 1, widthPt: 1000, heightPt: 500, title: `B0${n} Floor ${n}`, building: 'Main', floor: String(n), source: { app: 'plot', nativeId: `s${n}` } });
const item = (n, pageId = 'B01') => ({
  suiteId: `cam-${n}`, tag: `C-1-0${n}`, library: { categoryEntryId: 'e-cam', categoryName: 'Camera' }, pageId,
  position: { x: n / 10, y: 0.2 }, mediaIds: [], source: { app: 'plot', nativeId: `d${n}` },
});
const plotJob = (items = [item(1), item(2), item(3), item(4, 'B02')]) => ({
  format: 'kalvoe.job', version: 1, sourceApp: 'plot', job: { suiteJobId: 'job-1', name: 'Hoboken', source: { app: 'plot', nativeId: 'job-1' } },
  pages: [page(1), page(2)], items, annotations: [],
});
const template = { id: 't1', modules: [{ id: 'm1', categories: [{ id: 'c-cam', name: 'Camera', libraryEntryId: 'e-cam' }] }] };

function project() {
  const docs = new Map();
  let n = 0;
  const openDoc = async (id) => {
    const doc = docs.get(id);
    return {
      getSurveyMarkers: () => doc.markers, getSurveyMarkerKeys: () => Object.keys(doc.markers), applySurveyMarkers: (next) => { doc.markers = next; }, getByPage: () => doc.byPage || {}, applyByPage: (next) => { doc.byPage = next; },
      getMeta: (key) => doc.meta[key] ?? null, setMeta: (key, value) => { doc.meta[key] = value; },
    };
  };
  const files = () => [...docs.values()].map((doc) => ({ id: doc.id, markers: doc.markers, plotJob: doc.meta[PLOT_JOB_META] || null, walkDevices: doc.meta[WALK_DEVICES_META] || null, sentToPlot: doc.meta[SENT_TO_PLOT_META] || null }));
  const bring = (job, more = {}) => sendWalkToProject({
    supabase: null, walk: jobToWalk(job, []), template, moduleId: 'm1', ...more, categoryFor: { 'entry:e-cam': 'c-cam' },
    deletedHere: deletedJobDevices(files(), 'job-1'), homes: deviceHomes(files(), 'job-1'),
    download: async () => ({ data: new Blob(['pdf']), error: null }),
    addPdfToProject: async (_file, name) => {
      const id = name.includes('B01') ? 'doc-1' : 'doc-2';
      if (!docs.has(id)) docs.set(id, { id, name, file_path: `${id}.pdf`, markers: {}, meta: {} });
      return { id };
    },
    pageSizes: async () => (at) => (at === 1 ? PAGE : null), openDoc: more.openDoc || openDoc, newId: () => `id-${++n}`,
  });
  const client = {
    from: () => {
      let list = [...docs.values()];
      const query = {
        select: () => query, is: () => query,
        eq: (column, value) => { if (column === 'id') list = list.filter((doc) => doc.id === value); return query; },
        then: (done, failed) => Promise.resolve({ data: list, error: null }).then(done, failed),
      };
      return query;
    },
  };
  const keyOf = (doc, suiteId) => Object.keys(docs.get(doc).markers).find((key) => docs.get(doc).markers[key].suiteId === suiteId);
  const read = (documentId = null) => readReturnDocuments({ client, projectId: 'p1', documentId, openDoc });
  const sendBack = async (documentId) => plotReturnManifest({ job: { id: 'job-1', name: 'Hoboken' }, documents: await read(documentId) });
  const send = async (documentId = null) => {
    const documents = await read(documentId);
    const file = await buildPlotReturn({ client, projectId: 'p1', documents, templates: [template], openDoc, libraryOf: () => ({ categoryName: 'Camera' }) });
    return JSON.parse(await (await JSZip.loadAsync(await file.arrayBuffer())).file('package.json').async('string'));
  };
  const ids = () => [...docs.values()].flatMap((doc) => Object.values(doc.markers).map((marker) => marker.suiteId)).sort();
  return { docs, bring, keyOf, sendBack, send, ids, openDoc };
}

test('a device deleted in Survey stays out when the job comes again, and Plot is told', async () => {
  const p = project();
  await p.bring(plotJob());
  assert.equal((await p.sendBack()).removed, undefined);
  const key = p.keyOf('doc-1', 'cam-2');
  const kept = p.docs.get('doc-1').markers[key];
  delete p.docs.get('doc-1').markers[key];

  const back = await p.sendBack();
  assert.deepEqual(back.removed, [{ suiteId: 'cam-2', tag: 'C-1-02', pageId: 'B01', nativeId: 'd2' }]);
  assert.equal(back.items.some((entry) => entry.suiteId === 'cam-2'), false);

  for (let again = 0; again < 2; again += 1) {
    const result = await p.bring(plotJob());
    assert.deepEqual(result.deletedHere, ['C-1-02']);
    assert.deepEqual(p.ids(), ['cam-1', 'cam-3', 'cam-4']);
  }

  // History puts it back: it is not a deleted device any more.
  p.docs.get('doc-1').markers[key] = kept;
  assert.equal((await p.sendBack()).removed, undefined);
  assert.deepEqual((await p.bring(plotJob())).deletedHere, []);
});

test('a device deleted in Survey stays out when the walk comes again', async () => {
  const p = project();
  const walk = (items) => ({ ...plotJob(items), sourceApp: 'walkthru' });
  await p.bring(walk());
  assert.deepEqual(p.ids(), ['cam-1', 'cam-2', 'cam-3', 'cam-4']);
  assert.equal(p.docs.get('doc-1').meta[PLOT_JOB_META], undefined);
  delete p.docs.get('doc-1').markers[p.keyOf('doc-1', 'cam-2')];
  for (let again = 0; again < 2; again += 1) {
    assert.deepEqual((await p.bring(walk())).deletedHere, ['C-1-02']);
    assert.deepEqual(p.ids(), ['cam-1', 'cam-3', 'cam-4']);
  }
  // Out of the walk too, then a new one there: nothing is held back.
  assert.deepEqual((await p.bring(walk([item(1), item(3), item(4, 'B02')]))).deletedHere, []);
  await p.bring(walk());
  assert.deepEqual(p.ids(), ['cam-1', 'cam-2', 'cam-3', 'cam-4']);
});

test('a device somebody deletes while the job is on its way stays out too', async () => {
  const p = project();
  await p.bring(plotJob());
  // Before the send opens that drawing: two drawings save at the same time, so "when the other is done" is no fixed moment.
  const openDoc = async (documentId) => {
    const key = documentId === 'doc-2' && p.keyOf('doc-2', 'cam-4');
    if (key) delete p.docs.get('doc-2').markers[key];
    return p.openDoc(documentId);
  };
  assert.deepEqual((await p.bring(plotJob(), { openDoc })).deletedHere, ['C-1-04']);
  assert.deepEqual(p.ids(), ['cam-1', 'cam-2', 'cam-3']);
  assert.deepEqual((await p.sendBack()).removed.map(({ suiteId }) => suiteId), ['cam-4']);
});

test('one deleted on its old drawing while the job takes it to another stays out of that one too', async () => {
  const p = project();
  await p.bring(plotJob());
  // Before the send opens that drawing: two drawings save at the same time, so "when the other is done" is no fixed moment.
  const openDoc = async (documentId) => {
    const key = documentId === 'doc-2' && p.keyOf('doc-2', 'cam-4');
    if (key) delete p.docs.get('doc-2').markers[key];
    return p.openDoc(documentId);
  };
  assert.deepEqual((await p.bring(plotJob([1, 2, 3, 4].map((n) => item(n))), { openDoc })).deletedHere, ['C-1-04']);
  assert.deepEqual(p.ids(), ['cam-1', 'cam-2', 'cam-3']);
});

test('a drawing whose sheet Plot deleted is said, and only that one', () => {
  const file = (id, jobId, name) => ({ id, name, plotJob: jobId ? { jobId } : null, markers: {} });
  const files = [file('a', 'job-1', 'Hoboken - B02 Floor 2.pdf'), file('b', 'job-1', 'Hoboken - B01 Floor 1.pdf'), file('c', 'job-2', 'Annex.pdf'), file('d', null, 'Photo.pdf'),
    file('e', 'job-1', 'Hoboken - B01 Floor 1.pdf'), file('f', 'job-1', 'Hoboken - B02 Floor 2.pdf')];
  assert.deepEqual(drawingsGone(files, 'job-1', new Set(['b'])), ['Hoboken - B02 Floor 2']);
  assert.deepEqual(drawingsGone(files, null, new Set()), []);
  const { text, tone } = arrivalWords({ changed: 1, documents: [], goneDrawings: ['Hoboken - B02 Floor 2'] }, { isWalk: false });
  assert.equal(text, '1 drawing updated. 1 drawing is no longer in the job and stays in Survey: Hoboken - B02 Floor 2.');
  assert.equal(tone, 'warn');
});

test('a drawing somebody duplicated in Survey is not called gone from the job', () => {
  const file = (id, name, nativeId) => ({ id, name, plotJob: { jobId: 'job-1', pages: [{ page: 1, nativeId }] }, markers: {} });
  const files = [file('a', 'Oak - B01.pdf', 's1'), file('b', 'Oak - B01 (Copy).pdf', 's1'), file('c', 'Oak - B02 (Copy).pdf', 's2')];
  assert.deepEqual(drawingsGone(files, 'job-1', new Set(['a'])), ['Oak - B02 (Copy)']);
});

test('a drawing whose page the walker deleted is said, and only that one', () => {
  const file = (id, name, walkDevices, more) => ({ id, name, plotJob: null, markers: {}, walkDevices, ...more });
  const files = [file('a', 'Oak - Page 1.pdf', { 'walk-1': { d1: [] } }), file('b', 'Oak - Page 2.pdf', { 'walk-1': { d2: [] } }), file('c', 'Oak - Page 3.pdf', null, { jobMarks: { 'walk-1': ['m3'] } }),
    file('d', 'Annex.pdf', { 'walk-2': { d4: [] } }), file('e', 'Both.pdf', { 'walk-1': { d5: [] }, 'walk-2': { d5: [] } }), file('f', 'B01.pdf', { 'walk-1': { d6: [] } }, { plotJob: { jobId: 'job-1' } }),
    file('g', 'Moved.pdf', { 'walk-1': { d7: [] } }), file('h', 'Mine.pdf', null)];
  const input = { walk: { walk: { id: 'walk-1' }, floors: [{ nodes: [{ id: 'd1' }, { id: 'd7' }] }] }, files, touchedIds: ['a'], isWalk: true };
  assert.deepEqual(walkDrawingsGone({ ...input, result: {} }), ['Oak - Page 2', 'Oak - Page 3']);
  assert.deepEqual(walkDrawingsGone({ ...input, result: { skippedFloors: ['x'] } }), []);
  assert.deepEqual(walkDrawingsGone({ ...input, isWalk: false, result: {} }), []);
  const { text } = arrivalWords({ documents: [], goneDrawings: ['Oak - Page 2'] }, { isWalk: true });
  assert.match(text, /1 drawing is no longer in the walk and stays in Survey: Oak - Page 2\./);
});

test('a device that went to another sheet takes its work along, from a job and from a walk', async () => {
  for (const sourceApp of ['plot', 'walkthru']) {
    const p = project();
    await p.bring({ ...plotJob(), sourceApp });
    const key = p.keyOf('doc-1', 'cam-2');
    Object.assign(p.docs.get('doc-1').markers[key], { location: 'Lobby', note: { text: 'Ladder needed.', media: [{ id: 'photo-1' }] }, checklistResponses: { a: { selection: 'Y' } } });
    // The other sheet comes first in the job, then last.
    const result = await p.bring({ ...plotJob([item(1), item(2, 'B02'), item(3), item(4, 'B02')]), sourceApp });
    assert.deepEqual([result.added, result.deletedHere], [0, []], sourceApp);
    assert.deepEqual(p.ids(), ['cam-1', 'cam-2', 'cam-3', 'cam-4']);
    const moved = p.docs.get('doc-2').markers[p.keyOf('doc-2', 'cam-2')];
    assert.deepEqual([moved.location, moved.note.text, moved.note.media[0].id, moved.checklistResponses.a.selection], ['Lobby', 'Ladder needed.', 'photo-1', 'Y']);
    assert.ok(moved.bounds && moved.pageNumber === 1 && moved.suiteOrigin.pageId === 'B02');
    await p.bring({ ...plotJob([item(1), item(2), item(3), item(4, 'B02')]), sourceApp });
    assert.equal(p.docs.get('doc-1').markers[p.keyOf('doc-1', 'cam-2')].location, 'Lobby');
    assert.deepEqual(p.ids(), ['cam-1', 'cam-2', 'cam-3', 'cam-4']);
  }
});

test('once Plot takes the device out too, Survey forgets it', async () => {
  const p = project();
  await p.bring(plotJob());
  delete p.docs.get('doc-1').markers[p.keyOf('doc-1', 'cam-2')];
  await p.bring(plotJob([item(1), item(3), item(4, 'B02')]));
  assert.equal((await p.sendBack()).removed, undefined);
});

test('a device moved to another drawing is not a deleted one, one document sent alone included', async () => {
  const p = project();
  await p.bring(plotJob());
  const key = p.keyOf('doc-1', 'cam-2');
  p.docs.get('doc-2').markers[key] = p.docs.get('doc-1').markers[key];
  delete p.docs.get('doc-1').markers[key];
  assert.equal((await p.sendBack()).removed, undefined);
  assert.equal((await p.sendBack('doc-1')).removed, undefined);
  assert.ok(p.docs.get('doc-1').meta[PLOT_JOB_META].devices['cam-2'], 'a send changes nothing in the document');
});

test('a Building, Wing or Floor goes back only when the field changed it', async () => {
  const p = project();
  await p.bring(plotJob());
  const marker = p.docs.get('doc-1').markers[p.keyOf('doc-1', 'cam-3')];
  Object.assign(marker, { building: 'Annex', wing: 'East' });
  const { items } = await p.sendBack();
  assert.equal(items.length, 1);
  const [{ suiteId, building, wing, floor }] = items;
  assert.deepEqual({ suiteId, building, wing, floor }, { suiteId: 'cam-3', building: 'Annex', wing: 'East', floor: undefined });
});

test('a device of the walk that Plot had no Block for goes back with its Tag and Location, not as a device with no name', async () => {
  const p = project();
  await p.bring(plotJob());
  const doc = p.docs.get('doc-1');
  // As the walk left it: the sheet became Plot's, and Plot never sent this one.
  delete doc.meta[PLOT_JOB_META].devices['cam-3'];
  const marker = doc.markers[p.keyOf('doc-1', 'cam-3')];
  Object.assign(marker, { location: 'Lobby', suiteCategory: { name: 'Water sensor' }, suiteWalkBaseline: { ...marker.suiteWalkBaseline, location: 'Lobby', walk: { name: 'C-1-03', location: 'Lobby' } }, suiteOrigin: { ...marker.suiteOrigin, pageId: 'P01' } });
  const { items } = await p.sendBack();
  assert.deepEqual(items.map(({ suiteId, tag, location, pageId }) => [suiteId, tag, location, pageId]), [['cam-3', 'C-1-03', 'Lobby', 'B01']]);
});

test('devices with no Typical still get plain steps', () => {
  const none = { code: null, items: [] };
  assert.deepEqual(sharedChecklist([none]), ['Is the device installed?']);
  assert.deepEqual(sharedChecklist([{ ...none, lands: true }]), ['Is the cable pulled and labeled?', 'Is the device installed?', 'Is the cable landed on its port?', 'Does it work?']);
  assert.deepEqual(sharedChecklist([none, { code: 'K1', items: ['One?'] }]), ['One?']);
});

test('an import says what stays behind', () => {
  assert.equal(arrivalWords({ added: 4, documents: [], closets: 2, note: 'Ask for the key.' }).text,
    '4 devices added. 2 closets stay in the walk: Survey has no closets. Its note says: “Ask for the key.”');
  assert.equal(arrivalWords({ updated: 3, unchanged: 3, documents: [], closets: 2, note: 'Ask for the key.' }).text, 'Nothing new: all of it was already here.');
  assert.equal(arrivalWords({ updated: 3, unchanged: 3, documents: [], deletedHere: ['C-1-02'] }, { isWalk: false }).text,
    'Nothing new: all of it was already here. 1 device deleted in Survey stays out: C-1-02. History can bring it back.');
  assert.equal(walkNoteOf({ walk: {}, notes: [{ text: 'On a device', node_id: 'n1' }, { text: 'After 6 PM', node_id: null, floor_id: null }] }), 'After 6 PM');
  const joined = joinJobResults([{ deletedHere: ['A'], closets: 1, note: 'One.' }, { deletedHere: ['B'], closets: 2 }]);
  assert.deepEqual([joined.deletedHere, joined.closets, joined.note], [['A', 'B'], 3, 'One.']);
});

test('a drawing in no Project still says what the field changed', async () => {
  const p = project();
  await p.bring(plotJob());
  const doc = p.docs.get('doc-1');
  delete doc.markers[p.keyOf('doc-1', 'cam-2')];
  const back = await p.sendBack('doc-1');
  assert.deepEqual(back.removed, [{ suiteId: 'cam-2', tag: 'C-1-02', pageId: 'B01', nativeId: 'd2' }]);

  // Moved to another loose drawing of the job, it was not deleted.
  const other = p.docs.get('doc-2');
  const { markers } = other;
  const [any] = Object.values(doc.markers);
  markers.moved = { ...any, suiteId: 'cam-2', suiteWalkBaseline: { ...any.suiteWalkBaseline, from: 'd2' } };
  assert.equal((await p.sendBack('doc-1')).removed, undefined);

  // In a second copy of the job, it was.
  other.meta[PLOT_JOB_META] = { ...other.meta[PLOT_JOB_META], jobId: 'job-2' };
  assert.equal((await p.sendBack('doc-1')).removed?.length, 1);
});

test('a drawing sent on its own carries the changes inside the job file', async () => {
  const outer = new JSZip();
  outer.file('package.json', '{"sourceApp":"survey"}');
  const blob = await outer.generateAsync({ type: 'blob' });
  assert.equal(await withFieldChanges(blob, null), blob);
  const both = await JSZip.loadAsync(await (await withFieldChanges(blob, new Blob(['changes']))).arrayBuffer());
  assert.deepEqual(Object.keys(both.files).sort(), ['field-changes.kvjob', 'package.json']);
  assert.equal(await both.file('field-changes.kvjob').async('string'), 'changes');
});

test('a hidden mark never goes back as a red line and is not read as deleted, and a highlighter the job sent goes back', () => {
  const sent = (id) => ({ jobId: 'job-1', pageId: 'B01', pageNumber: 1, page: PAGE, id: `here-${id}`, sourceId: id, key: jobMarkupKey({ pageId: 'B01', id }) });
  const documents = [{
    documentId: 'doc-1', name: 'Hoboken - B01 Floor 1.pdf', markers: {}, importedMarkups: ['pen', 'yellow', 'gone', 'hidden'].map(sent),
    plotJob: { jobId: 'job-1', name: 'Hoboken', pages: [{ pageNumber: 1, pageId: 'B01', nativeId: 's1', page: PAGE }] },
    marks: { 1: { objects: [
      { type: 'line', id: 'here-pen', x1: 10, y1: 10, x2: 90, y2: 90, stroke: '#ff0000' },
      { type: 'path', tool: 'highlighter', id: 'here-yellow', path: [['M', 1, 1], ['L', 50, 50]] },
      { type: 'line', id: 'here-hidden', hidden: true, x1: 1, y1: 1, x2: 9, y2: 9 },
    ] } },
  }];
  const back = plotReturnManifest({ job: { id: 'job-1', name: 'Hoboken' }, documents });
  assert.deepEqual(back.annotations.map((mark) => mark.id), ['pen', 'yellow']);
  assert.deepEqual(back.inspectedMarkups.map((mark) => mark.id), ['pen', 'yellow', 'gone']);
});

test('a red line goes back to Plot looking as it does in Survey', () => {
  const at = { left: 100, top: 60 };
  const objects = [
    { id: 'note', type: 'textbox', ...at, width: 200, height: 24, text: 'Confirm height with owner', fill: '#ff0000', fontSize: 16, fontWeight: 'bold' },
    { id: 'box', type: 'rect', ...at, width: 80, height: 40, stroke: '#ff0000', strokeWidth: 3, fill: '#ffee00' },
    { id: 'tilted', type: 'rect', ...at, width: 80, height: 40, angle: 30, stroke: '#ff0000', strokeWidth: 1 },
  ];
  const documents = [{ documentId: 'd', name: 'Hoboken - B01.pdf', markers: {}, plotJob: { jobId: 'job-1', name: 'Hoboken', pages: [{ pageNumber: 1, pageId: 'B01', page: { width: 1000, height: 500 } }] }, marks: { 1: { objects } } }];
  const { annotations } = plotReturnManifest({ job: { id: 'job-1', name: 'Hoboken' }, documents });
  const [note, box, tilted] = ['note', 'box', 'tilted'].map((id) => annotations.find((mark) => mark.id === id));
  assert.equal(note.style.fontSize, 16);
  assert.equal(note.style.bold, true);
  assert.equal(note.style.border, undefined, 'no border nobody drew');
  assert.deepEqual(note.box.map(({ x }) => Math.round(x * 1000)), [100, 300, 300, 100]);
  assert.equal(box.style.width, 3);
  assert.equal(box.style.fill, '#ffee00');
  assert.equal(tilted.rotationDeg, 30);
  const [a, b, c, d] = tilted.points.map(({ x, y }) => [x * 1000, y * 500]);
  assert.equal(tilted.points.length, 4);
  assert.ok(Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) - Math.hypot(c[0] - d[0], c[1] - d[1])) < 0.01, 'its own corners');
  assert.ok(Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI - 30) < 0.1);
});

test('the answers of a device that waits for a Category keep their words', async () => {
  const p = project();
  const answers = [{ id: 'i_1', label: 'Is the cable pulled?', selection: 'Y' }];
  const job = plotJob([item(1), { ...item(2), library: { categoryEntryId: 'e-door', categoryName: 'Door' }, checklist: 'Is the cable pulled? Y', checklistAnswers: answers }]);
  await p.bring(job, { keepWaiting: true });
  const doc = p.docs.get('doc-1');
  const key = p.keyOf('doc-1', 'cam-2');
  assert.deepEqual(doc.markers[key].checklistResponses, { i_1: { selection: 'Y', label: 'Is the cable pulled?' } });
  doc.markers[key].note = { text: 'Ladder needed' };
  assert.deepEqual((await p.sendBack()).items.map((one) => [one.notes, one.checklistAnswers]), [['Ladder needed', answers]]);

  // Once the Template has its Category, they go under that checklist's own step.
  const doors = { id: 't1', modules: [{ id: 'm1', categories: [{ id: 'c-door', name: 'Door', libraryEntryId: 'e-door', checklist: [{ id: 'own-7', text: 'Is the cable pulled?' }] }] }] };
  const [connected] = Object.values(connectWaiting({ [key]: doc.markers[key] }, doors));
  assert.deepEqual([connected.categoryId, connected.checklistResponses], ['c-door', { 'own-7': { selection: 'Y' } }]);
});

test('with no Project, a walk, its Plot job and that job renamed find each other under any name', async () => {
  const setOf = (rows) => {
    const documents = rows.map(([name], index) => ({ id: `f${index}`, name, file_path: `f${index}.pdf` }));
    const opened = [];
    const from = (table) => {
      const query = { then: (done) => done({ data: table === 'documents' ? documents : documents.map(({ id }) => ({ document_id: id })), error: null }) };
      for (const key of ['select', 'in', 'order', 'limit', 'eq', 'is']) query[key] = () => query;
      query.not = () => ({ then: (done) => done({ data: [], error: null }) });
      return query;
    };
    const openDoc = async (id) => {
      opened.push(id);
      const [, { devices = [], jobId, marks = [] }] = rows[Number(id.slice(1))];
      return {
        getSurveyMarkers: () => Object.fromEntries(devices.map((suiteId) => [suiteId, { suiteId }])),
        getMeta: (key) => (key === PLOT_JOB_META ? (jobId ? { jobId } : null) : key === JOB_MARKUPS_META ? marks.map((sourceId) => ({ sourceId, jobId: 'other', pageNumber: 1 })) : null),
      };
    };
    return { opened, read: async (walk) => (await readProjectFiles({ supabase: { from }, openDoc, loose: { userId: 'me', walk } })).files.map((file) => file.name) };
  };
  const device = (id) => ({ suite_device_id: id });
  const mark = (id) => ({ pageNumber: 1, mark: { id } });
  const floors = (prefix) => [{ name: `${prefix[0]}Floor 1`, nodes: [device('cam-1')] }, { name: `${prefix[1]}Yard`, nodes: [], markups: [mark(`${prefix[2]}m1`)] }];
  const job = { source: 'Plot', walk: { id: 'job-1', name: 'Hoboken School' }, floors: [{ name: 'A01 Cover Page' }, ...floors(['B01 ', 'B02 ', 'field-mark-'])] };

  // The walk came first, as one file a drawing. Someone else's Floor 1 stays out.
  const walkFiles = setOf([['Harbor - Yard.pdf', { marks: ['m1'] }], ['Harbor - Floor 1.pdf', { devices: ['cam-1'] }], ['Annex - Floor 1.pdf', { devices: ['cam-9'] }], ['Roof.pdf', {}]]);
  assert.deepEqual(await walkFiles.read(job), ['Harbor - Yard.pdf', 'Harbor - Floor 1.pdf']);
  assert.ok(!walkFiles.opened.includes('f3'));

  // The job has another name now: its cover page comes along too. A copy of the job is another job.
  const jobFiles = setOf([
    ['Old - B02 Yard.pdf', { jobId: 'job-1', marks: ['field-mark-m1:line:0'] }], ['Old - B01 Floor 1.pdf', { jobId: 'job-1', devices: ['cam-1'] }],
    ['Old - A01 Cover Page.pdf', { jobId: 'job-1' }], ['Copy - B01 Floor 1.pdf', { jobId: 'job-2', devices: ['cam-1'] }],
  ]);
  assert.deepEqual(await jobFiles.read(job), ['Old - B02 Yard.pdf', 'Old - B01 Floor 1.pdf', 'Old - A01 Cover Page.pdf']);

  // The walk again, after the job took its drawings over.
  const taken = setOf([['Old - B02 Yard, page 1.pdf', { jobId: 'job-1', marks: ['field-mark-m1'] }], ['Old - B01 Floor 1.pdf', { jobId: 'job-1', devices: ['cam-1'] }]]);
  assert.deepEqual(await taken.read({ source: 'Walkthru', walk: { id: 'walk-9', name: 'Harbor' }, floors: floors(['', '', '']) }), ['Old - B02 Yard, page 1.pdf', 'Old - B01 Floor 1.pdf']);
  // A walk of one drawing gives it the walk's name.
  const one = setOf([['Old - B02 Harbor.pdf', { jobId: 'job-1', devices: ['cam-1'] }]]);
  assert.deepEqual(await one.read({ source: 'Walkthru', walk: { id: 'walk-9', name: 'Harbor' }, floors: [{ name: 'Level 1', nodes: [device('cam-1')] }] }), ['Old - B02 Harbor.pdf']);

  // Everything is here by its name: no other file is opened.
  const named = setOf([['Harbor - Yard.pdf', { marks: ['m1'] }], ['Harbor - Floor 1.pdf', { devices: ['cam-1'] }], ['Annex - Floor 1.pdf', {}]]);
  await named.read({ source: 'Walkthru', walk: { id: 'walk-9', name: 'Harbor' }, floors: floors(['', '', '']) });
  assert.deepEqual(named.opened.sort(), ['f0', 'f1']);
});

test('a page with marks and no device finds its file too, from the walk and from the job renamed', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 100]);
  const blob = new Blob([await pdf.save()], { type: 'application/pdf' });
  const sheet = { id: 'f1', name: 'Old - B01 Yard.pdf', file_path: 'f1.pdf', markers: {}, plotJob: { jobId: 'job-1' }, markupJobs: ['job-1'], markPages: { 'field-mark-m1': 1 } };
  const floor = { name: 'Yard', nodes: [], markups: [{ pageNumber: 1, mark: { id: 'm1' } }] };
  const place = openWalkSheets({ files: [sheet], readFile: async () => blob });
  const parts = await place({ floor, name: 'Harbor - Yard.pdf', blob, nodes: [], pageLocations: [] });
  // Plot owns its Sheet: the walk's page takes nothing off it and draws nothing twice.
  assert.deepEqual(parts.map((part) => [part.document?.id, part.same, part.markups]), [['f1', true, []]]);

  const floors = [{ name: 'B01 Yard', markups: [{ pageNumber: 1, mark: { id: 'field-mark-m1' } }] }, { name: 'A01 Cover Page' }];
  const cover = { id: 'f2', name: 'Old - A01 Cover Page.pdf', file_path: 'f2.pdf' };
  const find = await openJobSheets({
    supabase: null, projectId: null, jobId: 'job-1', jobName: 'New', files: [sheet, cover], readFile: async () => blob,
    readMarks: async (id) => (id === 'f1' ? sheet : { markers: {}, markupJobs: [], plotJob: { jobId: 'job-1' } }),
    sheets: floors.map((one) => ({ name: `New - ${one.name}.pdf`, floor: one })),
  });
  assert.deepEqual([(await find(floors[0], blob)).document?.id, (await find(floors[1], blob)).document?.id], ['f1', 'f2']);
});

test('a job in no Project finds only its own drawings when it comes again', async () => {
  const names = ['Hoboken - B01 Floor 1.pdf', 'Hoboken - B01 Floor 1.pdf', 'Hoboken - C01 Riser.pdf', 'Hoboken Annex.pdf', 'Hoboken - photo of the roof.pdf'];
  const documents = names.map((name, index) => ({ id: `f${index}`, name, file_path: `f${index}.pdf` }));
  const meta = { f0: { jobId: 'job-2' }, f1: { jobId: 'job-1' }, f2: { jobId: 'job-1' } };
  const asked = [];
  const from = (table) => {
    const query = { then: (done) => done({ data: table === 'documents' ? documents : documents.map(({ id }) => ({ document_id: id })), error: null }) };
    for (const key of ['select', 'in', 'order', 'limit']) query[key] = () => query;
    for (const key of ['eq', 'is']) query[key] = (column, value) => { if (table === 'documents') asked.push([column, value]); return query; };
    query.not = () => ({ then: (done) => done({ data: [], error: null }) });
    return query;
  };
  const opened = [];
  const openDoc = async (id) => {
    opened.push(id);
    return { getSurveyMarkers: () => (id === 'f0' ? { a: { suiteId: 'cam-1' } } : {}), getMeta: (key) => (key === PLOT_JOB_META ? meta[id] || null : null) };
  };
  const read = async (walk) => (await readProjectFiles({ supabase: { from }, openDoc, loose: { userId: 'me', walk } })).files.map((file) => file.id);
  const walk = { source: 'Plot', walk: { id: 'job-1', name: 'Hoboken' }, floors: [{ nodes: [{ suite_device_id: 'cam-1' }] }] };
  // f0 is a copy of the job with the same devices: another job.
  assert.deepEqual(await read(walk), ['f1', 'f2']);
  assert.deepEqual(asked.filter(([, value]) => value !== false), [['project_id', null], ['user_id', 'me'], ['user_archived_at', null], ['superseded_by', null],
    ['project_id', null], ['user_id', 'me']], 'the earlier versions of them are only their own too');
  assert.ok(!opened.includes('f3'));
  // The walk the job was made from finds the drawing that holds its devices.
  assert.deepEqual(await read({ ...walk, source: 'Walkthru', walk: { id: 'walk-9', name: 'Hoboken' } }), ['f0']);

  const place = await openJobSheets({
    supabase: null, projectId: null, jobId: 'job-1', jobName: 'Hoboken', files: [documents[1], documents[2]], readMarks: async () => ({ markers: {}, markupJobs: [] }),
    readFile: async () => null, sheets: [{ name: 'Hoboken - B01 Floor 1.pdf', floor: walk.floors[0] }, { name: 'Hoboken - C02 New.pdf', floor: {} }],
  });
  assert.equal((await place(walk.floors[0], new Blob(['x']))).document.id, 'f1');
});

test('marks nobody touched go back to Plot as untouched, whole and with the walk\'s own id, and a changed one with its number', () => {
  const byPage = {};
  const meta = {};
  let n = 0;
  const handle = {
    getByPage: () => byPage, applyByPage: (next) => Object.assign(byPage, next), getMeta: (key) => meta[key] ?? null, setMeta: (key, value) => { meta[key] = value; },
  };
  const style = { width: 2, opacity: 1 };
  const scale = { ppu: 72, unit: 'ft', ratio: 1 };
  const length = { id: 'len', shape: 'line', color: '#ff0000', style, points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.1 }], measure: { kind: 'length', scale } };
  const path = { id: 'way', shape: 'polyline', color: '#ff0000', style, points: [{ x: 0.5, y: 0.5 }, { x: 0.6, y: 0.5 }, { x: 0.6, y: 0.7 }] };
  const bring = (jobId, marks) => importJobMarkups({ handle, floor: { markups: marks.map((mark) => ({ pageNumber: 1, mark: { kind: 'markup', pageId: jobId === 'walk-1' ? 'P1' : 'B01', ...mark } })) }, pageSize: () => PAGE, jobId, newId: () => `new-${n += 1}` });
  bring('walk-1', [length, path]);
  // Plot sends its copy of the path in pieces, and no mark for the length.
  bring('job-1', [{ ...path, id: 'field-mark-way' }, { ...path, id: 'field-mark-way:reading', shape: 'text', text: '18 ft', points: [{ x: 0.55, y: 0.55 }] }]);
  const back = () => plotReturnManifest({
    job: { id: 'job-1', name: 'Hoboken' },
    documents: [{
      documentId: 'd', name: 'Hoboken - B01.pdf', markers: {}, marks: byPage, importedMarkups: meta[JOB_MARKUPS_META],
      plotJob: { jobId: 'job-1', name: 'Hoboken', pages: [{ pageNumber: 1, pageId: 'B01', page: PAGE }] },
    }],
  }).annotations;
  const first = back();
  const walkMark = first.find((mark) => mark.walkMarkId);
  assert.equal(walkMark.walkMarkId, 'len');
  assert.equal(walkMark.untouched, true);
  const whole = first.find((mark) => mark.shape === 'polyline');
  assert.equal(whole.id, 'field-mark-way', 'the mark, not its number');
  assert.equal(whole.untouched, true);
  const object = byPage[1].objects.find((one) => one.id === meta[JOB_MARKUPS_META].find((entry) => entry.sourceId === 'field-mark-way').id);
  object.strokeWidth = 6;
  const changed = back().find((mark) => mark.id === 'field-mark-way');
  assert.equal(changed.untouched, undefined);
  assert.equal(changed.style.width, 6);
});

test('a length measured in Survey goes back to Plot with its number, and a turned box Plot sent keeps its angle', () => {
  const objects = [
    { id: 'm', type: 'line', x1: 100, y1: 100, x2: 244, y2: 100, left: 100, top: 100, width: 144, height: 0, stroke: '#ff0000', strokeWidth: 1, data: { id: 'm', type: 'measure', measure: { kind: 'length', scale: { ptPerUnit: 14.4, unit: 'ft' } } } },
    { id: 'box', type: 'rect', left: 100, top: 60, width: 80, height: 40, angle: 30, stroke: '#ff0000', strokeWidth: 1 },
  ];
  const { annotations } = plotReturnManifest({
    job: { id: 'job-1', name: 'Hoboken' },
    documents: [{
      documentId: 'd', name: 'Hoboken - B01.pdf', markers: {}, marks: { 1: { objects } },
      importedMarkups: [{ jobId: 'job-1', id: 'box', sourceId: 'field-mark-box', pageId: 'B01', pageNumber: 1, page: PAGE, key: jobMarkupKey({ pageId: 'B01', id: 'field-mark-box' }) }],
      plotJob: { jobId: 'job-1', name: 'Hoboken', pages: [{ pageNumber: 1, pageId: 'B01', page: PAGE }] },
    }],
  });
  const measured = annotations.find((mark) => mark.id === 'm');
  assert.equal(measured.measure?.kind, 'length');
  assert.match(measured.reading || '', /10/);
  assert.equal(annotations.find((mark) => mark.id === 'field-mark-box').rotationDeg, 30);
});

test('a red line the field drew stays one mark when the as-built comes, keeps a later change, and its deletion reaches Plot', () => {
  let byPage = { 1: { objects: ['red-1', 'red-2'].map((id, i) => ({ id, type: 'rect', left: 400 + 120 * i, top: 100, width: 80, height: 40, stroke: '#ff0000', strokeWidth: 5, data: { id, type: 'rect' } })) } };
  const meta = {};
  const handle = { getByPage: () => byPage, applyByPage: (next) => { byPage = { ...byPage, ...next }; }, getMeta: (key) => meta[key] ?? null, setMeta: (key, value) => { meta[key] = value; } };
  const fromPlot = ['red-1', 'red-2'].map((id, i) => ({
    pageNumber: 1, mark: { kind: 'markup', id: `field-mark-${id}`, pageId: 'B01', shape: 'rectangle', color: '#ff0000', style: { width: 2, opacity: 1 }, points: [{ x: 0.4 + 0.12 * i, y: 0.2 }, { x: 0.48 + 0.12 * i, y: 0.28 }] },
  }));
  const bring = () => importJobMarkups({ handle, floor: { markups: fromPlot }, pageSize: () => PAGE, jobId: 'job-1', newId: () => 'copy' });
  bring();
  bring();
  assert.deepEqual(byPage[1].objects.map((one) => [one.id, one.strokeWidth]), [['red-1', 5], ['red-2', 5]]);
  byPage = { 1: { objects: byPage[1].objects.slice(0, 1) } };
  bring();
  assert.equal(byPage[1].objects.length, 1, 'a deleted one stays out');
  const back = plotReturnManifest({
    job: { id: 'job-1', name: 'Hoboken' },
    documents: [{ documentId: 'd', name: 'Hoboken - B01.pdf', markers: {}, marks: byPage, importedMarkups: meta[JOB_MARKUPS_META], plotJob: { jobId: 'job-1', name: 'Hoboken', pages: [{ pageNumber: 1, pageId: 'B01', page: PAGE }] } }],
  });
  assert.deepEqual(back.annotations.map((mark) => [mark.id, mark.untouched, mark.style.width]), [['field-mark-red-1', undefined, 5]]);
  assert.ok(back.inspectedMarkups.some((mark) => mark.id === 'field-mark-red-2'), 'Plot is told it is gone');
});

test('two crews on one job: a job that comes again adds the other crew\'s lines and answers to this one\'s', async () => {
  const { mergedNote } = await import('../supabase/functions/_shared/suite/walkthruHandoff.js');
  assert.equal(mergedNote('Desk', 'Desk\nOne', 'Desk\nTwo'), 'Desk\nOne\nTwo');
  assert.equal(mergedNote('Desk\nLadder', 'Desk\nLadder\nOne', 'Desk'), 'Desk\nOne', 'a line taken out here stays out');
  assert.equal(mergedNote('Desk', 'Desk 2', 'Desk 3'), 'Desk 3', 'both changed one line: this one stays');
  assert.equal(mergedNote('Desk', 'Desk 2', 'Desk'), 'Desk 2');
});

test('two crews on one job: a send back says what the note and answers were, and the job that comes again brings both crews', async () => {
  const listed = { id: 't1', modules: [{ id: 'm1', categories: [{ id: 'c-cam', name: 'Camera', libraryEntryId: 'e-cam', checklist: [{ id: 'cable', text: 'Cable in' }, { id: 'plate', text: 'Plate on' }] }] }] };
  const answer = (id, label, selection) => ({ id, label, selection });
  const job = (more) => plotJob([{ ...item(1), ...more }, item(2)]);
  const p = project();
  await p.bring(job({ notes: 'Desk note', checklistAnswers: [answer('plate', 'Plate on', 'Y')] }), { template: listed });
  const marker = () => p.docs.get('doc-1').markers[p.keyOf('doc-1', 'cam-1')];
  assert.deepEqual((await p.sendBack()).items, [], 'nothing changed, nothing sent');

  marker().note = { ...marker().note, text: 'Desk note\nCrew two' };
  marker().checklistResponses = { ...marker().checklistResponses, cable: { selection: 'N' } };
  const [back] = (await p.sendBack()).items;
  assert.deepEqual(back.was, { notes: 'Desk note', answers: { plate: 'Y' } });
  assert.equal(back.notes, 'Desk note\nCrew two');

  // Crew one's line and its other answer to Plate on, taken in Plot meanwhile.
  await p.bring(job({ notes: 'Desk note\nCrew one', checklistAnswers: [answer('plate', 'Plate on', 'N')] }), { template: listed });
  assert.equal(marker().note.text, 'Desk note\nCrew one\nCrew two');
  assert.deepEqual([marker().checklistResponses.plate.selection, marker().checklistResponses.cable.selection], ['N', 'N']);
  const [again] = (await p.sendBack()).items;
  assert.deepEqual(again.was, { notes: 'Desk note\nCrew one', answers: { plate: 'N' } });
});

// A device copied in Plot keeps its shared id, so each copy is told from the others by Plot's own id for it.
const twin = (id, tag, pageId, x) => ({ ...item(1, pageId), tag, position: { x, y: 0.6 }, source: { app: 'plot', nativeId: id } });
const copied = () => plotJob([item(1), twin('d1b', 'C-1-09', 'B01', 0.7), twin('d1c', 'C-2-01', 'B02', 0.1), item(2)]);
const markerOf = (p, from) => [...p.docs.values()].flatMap((doc) => Object.values(doc.markers)).find((marker) => marker.suiteWalkBaseline.from === from);

test('a device copied in Plot: each copy keeps its own words, and each goes back as itself', async () => {
  const p = project();
  await p.bring(copied());
  assert.deepEqual(['d1', 'd1b', 'd1c'].map((id) => markerOf(p, id)?.name), ['C-1-01', 'C-1-09', 'C-2-01']);
  for (const id of ['d1', 'd1b', 'd1c']) markerOf(p, id).note = { ...markerOf(p, id).note, text: `Crew at ${id}` };
  markerOf(p, 'd1c').location = 'Lobby';

  const told = async () => (await p.sendBack()).items.map((one) => [one.source.nativeId, one.copy, one.notes, one.location]);
  const all = [['d1', true, 'Crew at d1', undefined], ['d1b', true, 'Crew at d1b', undefined], ['d1c', true, 'Crew at d1c', 'Lobby']];
  assert.deepEqual(await told(), all);

  // The job again, in another order: nothing swaps, nothing doubles.
  const job = copied();
  await p.bring({ ...job, items: [...job.items].reverse() });
  assert.deepEqual(p.ids(), ['cam-1', 'cam-1', 'cam-1', 'cam-2']);
  assert.deepEqual(await told(), all);
});

test('a copy deleted in Survey stays out, and the device it was made from stays in', async () => {
  const p = project();
  await p.bring(copied());
  const [key] = Object.entries(p.docs.get('doc-1').markers).find(([, marker]) => marker.suiteWalkBaseline.from === 'd1b');
  delete p.docs.get('doc-1').markers[key];
  assert.deepEqual((await p.sendBack()).removed, [{ suiteId: 'cam-1', tag: 'C-1-09', pageId: 'B01', nativeId: 'd1b' }]);
  assert.deepEqual((await p.bring(copied())).deletedHere, ['C-1-09']);
  assert.deepEqual([markerOf(p, 'd1b'), markerOf(p, 'd1')?.name, markerOf(p, 'd1c')?.name], [undefined, 'C-1-01', 'C-2-01']);
});

test('a walk that comes again after Plot took its devices over deletes none of them', async () => {
  const p = project();
  const walk = (more = {}) => ({ ...plotJob([1, 2].map((n) => ({ ...item(n), ...(n === 1 ? more : {}), source: { app: 'walkthru', nativeId: `n${n}` } }))), sourceApp: 'walkthru' });
  await p.bring(walk());
  await p.bring(plotJob());
  assert.equal(markerOf(p, 'd1')?.suiteId, 'cam-1', 'it has Plot\'s own id now');
  const again = await p.bring(walk({ location: 'Late door' }));
  assert.deepEqual(again.deletedHere, []);
  assert.equal(markerOf(p, 'd1').location, 'Late door');
  assert.deepEqual(p.ids(), ['cam-1', 'cam-2', 'cam-3', 'cam-4']);
});

test('a copy whose Block is gone from the job is not taken for another copy on its page', () => {
  const { itemOf } = deviceKeys([twin('d1b', 'C-1-09', 'B01', 0.7), twin('d1c', 'C-2-01', 'B02', 0.1)]);
  const marker = (from, pageId) => ({ suiteId: 'cam-1', suiteOrigin: { pageId }, suiteWalkBaseline: { from } });
  assert.equal(itemOf('cam-1', marker('d1', 'B01')), null);
  assert.equal(itemOf('cam-1', marker('d1c', 'B01')).tag, 'C-2-01', 'one that moved is still itself');
  // Brought in before Survey kept Plot's own id: its page says which.
  assert.equal(itemOf('cam-1', marker(undefined, 'B02')).tag, 'C-2-01');
});

test('a job\'s photos and recordings say which copy they are of', () => {
  const media = ['photo', 'audio'].map((kind) => ({ mediaId: `m-${kind}`, kind, suiteId: 'cam-1', file: `media/${kind}`, mimeType: kind === 'photo' ? 'image/jpeg' : 'audio/mp4' }));
  const job = { ...copied(), media };
  job.items[1].mediaIds = media.map((one) => one.mediaId);
  assert.deepEqual([...jobPhotos(job), ...jobRecordings(job)].map((one) => one.deviceIds), [['d1b'], ['d1b']]);
  const plain = { ...plotJob(), media };
  plain.items[0].mediaIds = media.map((one) => one.mediaId);
  assert.ok(jobPhotos(plain).every((one) => !one.deviceIds));
});

test('a drawing that changed is a new document: what the job no longer has is said there', async () => {
  const opened = [];
  await markDevicesGone({
    files: [{ id: 'old', markers: { a: { suiteId: 'cam-9', name: 'C-9', suiteWalkBaseline: { from: 'd9' } } }, plotJob: { jobId: 'job-1' } }],
    walk: jobToWalk(plotJob(), []), jobId: 'job-1', isWalk: false, touched: new Set(['old']), newIds: new Map([['old', 'new']]),
    openDoc: async (id) => { opened.push(id); return { getSurveyMarkers: () => ({}), applySurveyMarkers: () => {} }; },
  });
  assert.deepEqual(opened, ['new']);
});

test('what the crew made, sent to Plot and deleted since stays out when Plot sends it back', async () => {
  const p = project();
  await p.bring(plotJob());
  const doc = p.docs.get('doc-1');
  const made = (id, x) => ({ id, name: id, categoryId: 'c-cam', pageNumber: 1, bounds: { x, y: 300, width: 20, height: 20 } });
  Object.assign(doc.markers, { f1: made('f1', 300), f2: made('f2', 400) });
  const line = (id, left) => ({ id, type: 'Rect', tool: 'rect', left, top: 300, width: 80, height: 40, stroke: '#ff0000', strokeWidth: 2, fill: 'transparent', data: { id, type: 'rect' } });
  doc.byPage = { 1: { objects: [line('red-1', 100), line('red-2', 200)] } };
  const sent = await p.send();
  assert.deepEqual(sent.items.map((one) => one.suiteId), ['f1', 'f2']);
  assert.deepEqual(sent.annotations.map((mark) => mark.id), ['red-1', 'red-2']);
  const { prints, ...went } = doc.meta[SENT_TO_PLOT_META]['job-1'];
  assert.deepEqual(went, { marks: ['red-1', 'red-2'], devices: { f1: ['f1', 'B01'], f2: ['f2', 'B01'] } });
  assert.deepEqual(Object.entries(prints).map(([id, { print }]) => [id, Boolean(print)]), [['red-1', true], ['red-2', true]]);

  // Gone here while the as-built is on its way.
  delete doc.markers.f2;
  doc.byPage = { 1: { objects: [line('red-1', 100)] } };
  const found = (id, x) => ({ ...item(1), suiteId: id, tag: id, position: { x, y: 0.6 }, source: { app: 'plot', nativeId: `plot-${id}` } });
  const job = plotJob([item(1), item(2), item(3), item(4, 'B02'), found('f1', 0.3), found('f2', 0.4)]);
  assert.deepEqual((await p.bring(job)).deletedHere, ['f2']);
  assert.deepEqual(p.ids(), ['cam-1', 'cam-2', 'cam-3', 'cam-4', 'f1']);
  const back = (id) => ({ mark: { ...sent.annotations.find((mark) => mark.id === id), id: `field-mark-${id}` }, pageNumber: 1 });
  const bringMarks = async (marks) => importJobMarkups({ handle: await p.openDoc('doc-1'), floor: { markups: marks }, pageSize: () => PAGE, jobId: 'job-1', newId: () => 'new' });
  await bringMarks([back('red-1'), back('red-2'), back('red-2')]);
  assert.deepEqual(doc.byPage[1].objects.map((one) => one.id), ['red-1']);
  // Another crew's red line, never sent from here, comes in.
  const other = back('red-1');
  await bringMarks([{ ...other, mark: { ...other.mark, id: 'field-mark-theirs', points: other.mark.points.map(({ x, y }) => ({ x: x + 0.3, y })) } }]);
  assert.equal(doc.byPage[1].objects.length, 2);

  // Plot is told of both.
  const told = await p.send();
  assert.deepEqual(told.removed.map((one) => one.suiteId), ['f2']);
  assert.ok(told.inspectedMarkups.some((mark) => mark.id === 'field-mark-red-2'));
  assert.ok(!told.annotations.some((mark) => mark.id === 'field-mark-red-2'));
});

// A box the crew drew: it went to Plot, the designer took it, and Plot's job brings it.
async function redLine({ here = () => {}, again = false, plot = {} } = {}) {
  const p = project();
  await p.bring(plotJob());
  const doc = p.docs.get('doc-1');
  const box = { id: 'red-1', type: 'Rect', tool: 'rect', left: 100, top: 300, width: 80, height: 40, stroke: '#ff0000', strokeWidth: 2, fill: 'transparent', data: { id: 'red-1', type: 'rect' } };
  doc.byPage = { 1: { objects: [box] } };
  const sent = await p.send();
  here(doc.byPage[1].objects[0]);
  if (again) await p.send();
  const mark = { ...sent.annotations[0], id: 'field-mark-red-1' };
  const bring = async (more) => importJobMarkups({ handle: await p.openDoc('doc-1'), floor: { markups: [{ mark: { ...mark, ...more }, pageNumber: 1 }] }, pageSize: () => PAGE, jobId: 'job-1', newId: () => 'new' });
  const shown = () => doc.byPage[1].objects.map((one) => [one.id, Math.round(one.left), one.stroke]);
  const told = async () => (await p.send()).annotations.map((one) => Boolean(one.untouched));
  return { bring, shown, told, result: await bring(plot), further: mark.points.map(({ x, y }) => ({ x: x + 0.2, y })) };
}

test('a red line the designer changed before the job came back shows as the designer has it', async () => {
  const { further } = await redLine();
  const one = await redLine({ plot: { points: further, changedHere: true } });
  assert.equal(one.result.changed, 1);
  assert.equal(one.shown().length, 1);
  assert.ok(one.shown()[0][1] > 150);
  assert.deepEqual(await one.told(), [true], 'and Plot is not asked to put it back');
});

test('a red line the designer changes later follows, until the crew changes it too', async () => {
  const one = await redLine();
  assert.equal(one.result.changed, 0);
  assert.deepEqual(await one.told(), [true]);
  assert.equal((await one.bring({ points: one.further, changedHere: true })).changed, 1);
  assert.ok(one.shown()[0][1] > 150);
});

test('a red line the crew changed after it went stays theirs, and Plot looks at it', async () => {
  const { further } = await redLine();
  for (const again of [false, true]) {
    const one = await redLine({ here: (box) => { box.left = 130; }, again, plot: { points: further, changedHere: true } });
    assert.equal(one.result.changed, 0);
    assert.deepEqual(one.shown(), [['red-1', 130, '#ff0000']]);
    assert.deepEqual(await one.told(), [false]);
  }
});

test('a note in a box with a border keeps its size when the designer only gives it another colour', async () => {
  const p = project();
  await p.bring(plotJob());
  const doc = p.docs.get('doc-1');
  const note = buildNewTextCommitJSON({ text: 'Look here', left: 60, top: 60, innerWrapWidth: 160, naturalInnerHeight: 20, fill: '#ff0000', stroke: '#ff0000', strokeWidth: 2, backgroundColor: '#ffffcc', autoFit: false });
  doc.byPage = { 1: { objects: [{ ...note, id: 'note-1', data: { ...note.data, id: 'note-1' } }] } };
  const sent = (await p.send()).annotations[0];
  for (const color of ['#0000ff', '#00aa00']) {
    const mark = { ...sent, id: 'field-mark-note-1', color, style: { ...sent.style, padding: 1.77 }, changedHere: true };
    const { changed } = await importJobMarkups({ handle: await p.openDoc('doc-1'), floor: { markups: [{ mark, pageNumber: 1 }] }, pageSize: () => PAGE, jobId: 'job-1', newId: () => 'new' });
    assert.equal(changed, 1);
    const [now] = doc.byPage[1].objects;
    assert.deepEqual([now.left, now.top, now.width, now.height].map(Math.round), [note.left, note.top, note.width, note.height].map(Math.round));
  }
});

test('Plot\u2019s copy that only looks a little different does not take the place of the crew\u2019s', async () => {
  const { further } = await redLine();
  const one = await redLine({ plot: { points: further } });
  assert.deepEqual(one.shown(), [['red-1', 100, '#ff0000']]);
});

test('a found device moved to another drawing after it was sent is not told as deleted', async () => {
  const p = project();
  await p.bring(plotJob());
  const [one, two] = [p.docs.get('doc-1'), p.docs.get('doc-2')];
  one.markers.f1 = { id: 'f1', name: 'f1', categoryId: 'c-cam', pageNumber: 1, bounds: { x: 300, y: 300, width: 20, height: 20 } };
  await p.send();
  two.markers.f1 = one.markers.f1;
  delete one.markers.f1;
  assert.equal((await p.send('doc-1')).removed, undefined);
  delete two.markers.f1;
  assert.deepEqual((await p.send('doc-1')).removed.map((gone) => gone.suiteId), ['f1']);
});

test('the next drawing is uploaded while the one before it is saved, and a save that fails is not lost', async () => {
  const run = async (failOn = null) => {
    const log = [];
    const job = plotJob();
    let n = 0;
    const markers = new Map();
    const sent = await sendWalkToProject({
      supabase: null, walk: jobToWalk(job, []), template, moduleId: 'm1', categoryFor: { 'entry:e-cam': 'c-cam' },
      download: async () => ({ data: new Blob(['pdf']), error: null }),
      addPdfToProject: async (_file, name) => { const id = name.includes('B01') ? 'doc-1' : 'doc-2'; log.push(`add ${id}`); return { id }; },
      pageSizes: async () => (at) => (at === 1 ? PAGE : null), newId: () => `id-${++n}`,
      openDoc: async (id) => ({
        getSurveyMarkers: () => markers.get(id) || {}, applySurveyMarkers: (next) => markers.set(id, next), getByPage: () => ({}), getMeta: () => null, setMeta: () => {},
        drain: async () => { await new Promise((done) => { setTimeout(done, id === 'doc-1' ? 40 : 1); }); if (id === failOn) throw new Error('Failed to fetch'); log.push(`saved ${id}`); },
        destroy: () => log.push(`closed ${id}`),
      }),
      linkTemplate: async (id) => { log.push(`linked ${id}`); return true; },
    }).catch((error) => error);
    return { log, sent };
  };
  const { log, sent } = await run();
  assert.ok(log.indexOf('add doc-2') < log.indexOf('saved doc-1'));
  assert.deepEqual(log.slice(-3), ['saved doc-1', 'closed doc-1', 'linked doc-1']);
  // Said in the job's order, whichever was done first.
  assert.deepEqual(sent.documents.map(({ documentId, added }) => [documentId, added]), [['doc-1', 3], ['doc-2', 1]]);

  const cut = await run('doc-1');
  assert.match(cut.sent.message, /Failed to fetch/);
  assert.ok(cut.log.includes('closed doc-1') && cut.log.includes('closed doc-2'));
});

test('a drawing keeps what was drawn on the Sheet it came from, and forgets it when Plot no longer says', async () => {
  const p = project();
  const job = (drawn) => ({ ...plotJob(), pages: [{ ...page(1), plan: { box: {}, ...(drawn ? { drawn } : {}) } }, page(2)] });
  const kept = () => p.docs.get('doc-1').meta['suite.planDrawn'] ?? null;
  await p.bring(job('9.abc'));
  assert.deepEqual([kept(), p.docs.get('doc-2').meta['suite.planDrawn'] ?? null], ['9.abc', null]);
  await p.bring(job('9.abd'));
  assert.equal(kept(), '9.abd');
  await p.bring(job());
  assert.equal(kept(), null);
});
