// The crew changes something, Plot takes it, and the crew puts it back before the job comes to Survey again (KAL-1055).
// Survey used to tell Plot only what differs from the last job file, so Plot never heard and kept the crew's older word.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { buildPlotReturn } from '../src/suite/plotReturn.js';
import { SENT_TO_PLOT_META, buildWalkMarkers } from '../src/suite/walkthruHandoff.js';
import { withMarkNote } from '../src/utils/markNote.js';
import { stickyNoteItem } from '../src/utils/stickyNote.js';

const PAGE = { width: 1224, height: 792, rotation: 0 };
const template = { id: 't1', modules: [{ id: 'm1', categories: [{ id: 'c-cam', name: 'Camera', checklist: [] }] }] };
const node = (over = {}) => ({
  id: 'native-1', suite_device_id: 'dev-1', node_type_id: 'nt', page_index: 0, x_pct: 0.25, y_pct: 0.5,
  title: 'C-1', location: 'Lobby', wing: 'East', notes: 'Walk note.', origin_page_id: 'B01', ...over,
});
const send = (over, marker) => buildWalkMarkers({
  nodes: [node(over)], nodeTypes: [{ id: 'nt', name: 'Camera' }], template, moduleId: 'm1', categoryFor: { nt: 'c-cam' },
  pageSize: () => PAGE, existingMarkers: marker ? { m: marker } : {}, newId: () => 'm',
}).markers.m;

/** One drawing of the job, with what Survey keeps on it from send to send. */
function drawing(marker = null) {
  const doc = {
    documentId: 'd', name: 'Job - B01.pdf', filePath: 'd', markers: marker ? { m: marker } : {}, importedMarkups: null, sentToPlot: null, measureScales: null, marks: {}, ownPages: null, versions: [],
    plotJob: { jobId: 'job-1', name: 'Job', pages: [{ pageNumber: 1, pageId: 'B01', page: PAGE }], devices: {} },
  };
  const openDoc = async () => ({ getMeta: () => doc.sentToPlot, setMeta: (_key, value) => { doc.sentToPlot = structuredClone(value); } });
  const back = async () => {
    const blob = await buildPlotReturn({ known: { id: 'job-1', name: 'Job' }, documents: [doc], libraryOf: () => null, templates: [], openDoc });
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    return JSON.parse(await zip.file('package.json').async('string'));
  };
  return { doc, back };
}

test('what the crew puts back goes to Plot, named as put back, until the job comes again', async () => {
  const came = send();
  const { doc, back } = drawing(came);
  assert.deepEqual((await back()).items, []);

  doc.markers.m = { ...came, name: 'CREW', location: 'Crew room', wing: 'Crew wing', note: { ...came.note, text: 'Crew note' }, bounds: { ...came.bounds, x: came.bounds.x + 122.4 } };
  const [told] = (await back()).items;
  assert.deepEqual([told.tag, told.location, told.wing, told.notes, told.undone, told.takenSeen], ['CREW', 'Crew room', 'Crew wing', 'Crew note', undefined, {}]);

  doc.markers.m = came;
  for (let time = 0; time < 2; time += 1) {
    const [item] = (await back()).items;
    assert.deepEqual([item.tag, item.location, item.notes, item.position], ['C-1', 'Lobby', 'Walk note.', { x: 0.25, y: 0.5 }]);
    assert.deepEqual([...item.undone].sort(), ['location', 'notes', 'spot', 'tag', 'wing']);
    // Which notes were this crew's, so Plot never takes another crew's for one of them.
    assert.deepEqual(item.was.toldNotes, time ? ['Crew note', 'Walk note.'] : ['Crew note']);
  }

  // Plot took the Tag and sends the job again: that file holds everything up to then.
  doc.markers.m = send({ title: 'PLOT', taken: { tag: { said: 'CREW', at: 'one' } } }, came);
  assert.deepEqual((await back()).items, []);
});

test('only what was told goes again, beside what the crew changes next', async () => {
  const came = send();
  const { doc, back } = drawing({ ...came, name: 'CREW' });
  await back();
  doc.markers.m = { ...came, location: 'Crew room' };
  const [item] = (await back()).items;
  assert.deepEqual([item.tag, item.location, item.undone], ['C-1', 'Crew room', ['tag']]);
  assert.equal('position' in item, false);
  assert.equal('notes' in item, false);
});

test('a device the crew deleted, told, and brings back goes whole, until the job comes with it', async () => {
  const came = send();
  const { doc, back } = drawing(came);
  doc.plotJob.devices = { [came.suiteId]: ['C-1', 'B01', ...(came.suiteWalkBaseline.from ? [came.suiteWalkBaseline.from] : [])] };
  doc.sentAt = { 'job-1': 'first' };
  assert.deepEqual((await back()).items, []);
  delete doc.markers.m;
  const deleted = await back();
  assert.deepEqual([deleted.items, deleted.removed.map((one) => one.suiteId)], [[], [came.suiteId]]);

  doc.markers.m = { ...came, location: 'Crew room' };
  for (let time = 0; time < 2; time += 1) {
    const { items: [item], removed } = await back();
    assert.equal(removed, undefined);
    assert.deepEqual([item.back, item.tag, item.location, item.notes, item.position], [true, 'C-1', 'Crew room', 'Walk note.', { x: 0.25, y: 0.5 }]);
    // What Plot's file said too is no change, so a Plot that never deleted it asks about the room alone.
    assert.deepEqual([...item.undone].sort(), ['notes', 'spot', 'tag', 'wing']);
  }

  doc.sentAt = { 'job-1': 'second' };
  doc.markers.m = came;
  const after = (await back()).items;
  assert.ok(after.every((item) => !item.back));
});

test('a word the crew takes off is told as taken off', async () => {
  const came = send();
  const { back } = drawing({ ...came, location: '', wing: '' });
  const [item] = (await back()).items;
  assert.deepEqual([item.location, item.wing, item.undone], [null, null, undefined]);
});

test('Plot hears which of its takings the job file here knew of', async () => {
  const followed = send({ title: 'PLOT', taken: { tag: { said: 'CREW', at: 'one' } } }, { ...send(), name: 'CREW' });
  const [item] = (await drawing({ ...followed, name: 'CREW' }).back()).items;
  assert.deepEqual([item.tag, item.takenSeen], ['CREW', { tag: 'one' }]);
});

/** A drawing with one red line the job brought. */
function marked(more = {}) {
  const { doc, back } = drawing();
  const meta = {};
  const handle = { getByPage: () => doc.marks, applyByPage: (next) => { doc.marks = next; }, getMeta: (key) => (key === SENT_TO_PLOT_META ? doc.sentToPlot : meta[key]), setMeta: (key, value) => { meta[key] = value; } };
  const bring = (over) => {
    importJobMarkups({ handle, pageSize: () => PAGE, jobId: 'job-1', newId: () => 'new', floor: { markups: [{ pageNumber: 1, mark: { kind: 'markup', id: 'mark', pageId: 'B01', shape: 'line', color: '#ff0000', points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.3 }], style: { widthPt: 2 }, ...more, ...over } }] } });
    doc.importedMarkups = meta[JOB_MARKUPS_META];
  };
  bring({});
  const change = (make) => { doc.marks = { 1: { ...doc.marks[1], objects: doc.marks[1].objects.map(make) } }; };
  return { doc, bring, change, back: async () => (await back()).annotations[0] };
}

test('a red line the crew puts back goes to Plot as put back', async () => {
  const { doc, change, back } = marked();
  assert.equal((await back()).untouched, true);
  const before = doc.marks;
  change((object) => ({ ...object, stroke: '#00aa44' }));
  const told = await back();
  assert.deepEqual([told.untouched, told.undone, told.takenSeen, Boolean(told.print)], [undefined, undefined, '', true]);
  doc.marks = before;
  const undone = await back();
  assert.deepEqual([undone.untouched, undone.undone, undone.color.toLowerCase()], [undefined, true, '#ff0000']);
  assert.notEqual(undone.print, told.print);
});

test("a red line's Note and Subject go both ways", async () => {
  const { doc, bring, change, back } = marked({ note: 'Plot note', subject: 'Plot subject' });
  const words = () => { const { data } = doc.marks[1].objects[0]; return JSON.stringify(data); };
  assert.match(words(), /Plot note/);
  assert.deepEqual((await back()).changedFacts, []);
  change((object) => withMarkNote(object, 'Crew note'));
  const told = await back();
  assert.deepEqual([told.untouched, told.note, told.subject, told.changedFacts], [true, 'Crew note', 'Plot subject', ['note']]);
  // Words only the sender changed come in; the crew's stay.
  bring({ note: 'Plot note 2', subject: 'Plot subject 2' });
  assert.match(words(), /Crew note/);
  assert.match(words(), /Plot subject 2/);
  // Plot took the crew's Note and the designer changed it after.
  bring({ note: 'Plot note 3', subject: 'Plot subject 2', factsTaken: { note: 'Crew note', at: 'one' } });
  assert.match(words(), /Plot note 3/);
  const settled = await back();
  assert.deepEqual([settled.changedFacts, settled.factsSeen], [[], 'one']);
});

test('a red line changed in one way here and in another by its sender takes both, and Plot hears which was the crew\'s', async () => {
  const { doc, bring, change, back } = marked();
  const [was] = doc.marks[1].objects;
  const ink = () => doc.marks[1].objects[0].stroke;
  const at = () => { const { left } = doc.marks[1].objects[0]; return Math.round(left - was.left); };
  change((object) => ({ ...object, stroke: '#00aa44' }));
  assert.deepEqual((await back()).changedParts, ['look']);
  // The sender moved it: it moves here and keeps the crew's colour.
  bring({ points: [{ x: 0.2, y: 0.1 }, { x: 0.4, y: 0.3 }] });
  const moved = at();
  assert.ok(moved > 10);
  assert.equal(ink(), 'rgba(0, 170, 68, 1)');
  const told = await back();
  assert.deepEqual([told.untouched, told.changedParts], [undefined, ['look']]);
  // Both changed the colour: the crew's stays, and the rest still follows its sender.
  bring({ points: [{ x: 0.2, y: 0.1 }, { x: 0.4, y: 0.3 }], color: '#0000ff' });
  assert.deepEqual([ink(), at()], ['rgba(0, 170, 68, 1)', moved]);
  bring({ color: '#0000ff' });
  assert.deepEqual([ink(), at()], ['rgba(0, 170, 68, 1)', 0]);
});

test("a crew's sticky note goes to Plot as a note, with its words, paper color and spot", async () => {
  const { doc, back } = drawing();
  const { object } = stickyNoteItem({ text: 'Door swings in', color: '#74C0FC', id: 'n1' }).payload.items[0];
  doc.marks = { 1: { objects: [{ ...object, left: 612, top: 396 }] } };
  const [note] = (await back()).annotations;
  assert.deepEqual([note.id, note.shape, note.text, note.style.sticky.toLowerCase(), note.box.length], ['n1', 'text', 'Door swings in', '#74c0fc', 4]);
  assert.deepEqual([note.box[0].x, note.box[0].y].map((at) => Math.round(at * 100)), [50, 50]);
});

test("what the crew puts back before Plot's next job comes stays, and that crew alone", async () => {
  const came = send();
  const { doc, back } = drawing(came);
  const moved = { ...came, name: 'CREW', location: 'Crew room', note: { ...came.note, text: 'Crew note' }, bounds: { ...came.bounds, x: came.bounds.x + 122.4 } };
  doc.markers.m = moved;
  await back();
  const taken = { tag: { said: 'CREW', at: 'one' }, location: { said: 'Crew room', at: 'one' }, notes: { said: 'Crew note', at: 'one' }, spot: { x: 0.35, y: 0.5, at: 'one' } };
  const next = (marker, toldPlot) => buildWalkMarkers({
    nodes: [node({ title: 'CREW', location: 'Crew room', notes: 'Crew note', x_pct: 0.35, taken })], nodeTypes: [{ id: 'nt', name: 'Camera' }], template, moduleId: 'm1', categoryFor: { nt: 'c-cam' },
    pageSize: () => PAGE, existingMarkers: { m: marker }, newId: () => 'm', toldPlot,
  }).markers.m;
  const { devices } = doc.sentToPlot['job-1'].told;

  // Put back as Plot first sent it: that is newer than what Plot took, and Plot hears it at the next return.
  const kept = next(came, devices);
  assert.deepEqual([kept.name, kept.location, kept.note.text, kept.bounds], ['C-1', 'Lobby', 'Walk note.', came.bounds]);
  doc.markers.m = kept;
  const [item] = (await back()).items;
  assert.deepEqual([item.tag, item.location, item.notes, item.position.x], ['C-1', 'Lobby', 'Walk note.', 0.25]);

  // The same crew that left its change alone, and another crew that never told it, both follow Plot.
  for (const marker of [next(moved, devices), next(came, null)]) {
    assert.deepEqual([marker.name, marker.location, marker.note.text], ['CREW', 'Crew room', 'Crew note']);
    assert.ok(Math.abs(marker.bounds.x + marker.bounds.width / 2 - 0.35 * 1224) < 0.01);
  }
});

test('an answer the crew changed again after telling Plot stays', () => {
  const cams = { id: 't1', modules: [{ id: 'm1', categories: [{ id: 'c-cam', name: 'Camera', checklist: [{ id: 'q', text: 'Mounted' }] }] }] };
  const give = (selection, marker, toldPlot = null) => buildWalkMarkers({
    nodes: [node({ checklist_answers: [{ id: 'q', label: 'Mounted', selection }] })], nodeTypes: [{ id: 'nt', name: 'Camera' }], template: cams, moduleId: 'm1', categoryFor: { nt: 'c-cam' },
    pageSize: () => PAGE, existingMarkers: marker ? { m: marker } : {}, newId: () => 'm', toldPlot,
  }).markers.m;
  const came = give('N');
  const cleared = give('N', { ...came, checklistResponses: { q: { selection: null } } });
  assert.equal(cleared.checklistResponses.q.selection, null);
  assert.equal(give('Y', came).checklistResponses.q.selection, 'Y');
});

test('a red line changed here again after Plot took it follows Plot in the parts left alone, and keeps the new one', async () => {
  const { doc, bring, change, back } = marked();
  const [was] = doc.marks[1].objects;
  const over = (x) => [{ x, y: 0.1 }, { x: x + 0.2, y: 0.3 }];
  change((object) => ({ ...object, stroke: '#00aa44' }));
  const taken = { said: (await back()).print, at: 'one' };
  change((object) => ({ ...object, stroke: '#aa00aa' }));
  // Plot has it just as it was told, give or take a point: nothing moves here.
  const [before] = doc.marks[1].objects;
  bring({ color: '#00aa44', points: over(0.102), taken });
  assert.deepEqual(doc.marks[1].objects[0], before);
  assert.deepEqual((await back()).changedParts, ['look']);
  // The designer moves it after that.
  bring({ color: '#00aa44', points: over(0.2), taken, changedHere: true });
  const [now] = doc.marks[1].objects;
  assert.ok(now.left > was.left + 10);
  assert.match(now.stroke, /^#aa00aa$|^rgba\(170, 0, 170, 1\)$/);
});

test('a color put back after Plot took another one stays when Plot sends the one it took', async () => {
  const { doc, bring, change, back } = marked();
  const [was] = doc.marks[1].objects;
  change((object) => ({ ...object, stroke: '#00aa44' }));
  const taken = { said: (await back()).print, at: 'one' };
  change(() => was);
  bring({ color: '#00aa44', points: [{ x: 0.2, y: 0.1 }, { x: 0.4, y: 0.3 }], taken, changedHere: true });
  const [now] = doc.marks[1].objects;
  assert.ok(now.left > was.left + 10);
  assert.match(now.stroke, /^#ff0000$|^rgba\(255, 0, 0, 1\)$/);
  assert.deepEqual((await back()).changedParts, ['look']);
});

test('a photo the crew takes off a device or gives to another one goes to Plot, and so does one put back', async () => {
  const ref = (sourceId) => ({ id: `walkthru-photo-${sourceId}`, sourceId, source: 'walkthru', kind: 'photo', bucket: 'b', path: `${sourceId}.jpg` });
  const own = { id: 'crew-1', kind: 'photo', bucket: 'b', path: 'crew-1.jpg' };
  const came = send();
  const with_ = (marker, media, listed) => ({
    ...marker, note: { ...marker.note, media }, suiteWalkBaseline: { ...marker.suiteWalkBaseline, media: listed, mediaFrom: { 'job-1': listed } },
  });
  // Plot has p1, p2 and one that never came in here, on the first; nothing on the second.
  const first = with_(came, [ref('p1'), ref('p2')], ['p1', 'p2']);
  first.suiteWalkBaseline.mediaFrom['job-1'] = ['p1', 'p2', 'too-big'];
  const second = { ...with_(came, [], []), id: 'n', suiteId: 'dev-2', name: 'C-2', suiteWalkBaseline: { ...came.suiteWalkBaseline, name: 'C-2', from: 'native-2', media: [], mediaFrom: { 'job-1': [] } }, suiteOrigin: { ...came.suiteOrigin, tag: 'C-2' } };
  const { doc } = drawing(first);
  doc.markers.n = second;
  doc.sentAt = { 'job-1': 'one' };
  const openDoc = async () => ({ getMeta: () => doc.sentToPlot, setMeta: (_key, value) => { doc.sentToPlot = structuredClone(value); } });
  const items = async () => {
    const blob = await buildPlotReturn({ known: { id: 'job-1', name: 'Job' }, documents: [doc], libraryOf: () => null, templates: [], openDoc, readMedia: async () => new Blob(['photo']) });
    const pack = JSON.parse(await (await JSZip.loadAsync(await blob.arrayBuffer())).file('package.json').async('string'));
    return Object.fromEntries(pack.items.map((item) => [item.tag || item.source.nativeId, { has: item.mediaIds, off: item.mediaOff }]));
  };
  assert.deepEqual(await items(), {});

  doc.markers.m = { ...first, note: { ...first.note, media: [ref('p1'), own] } };
  doc.markers.n = { ...second, note: { ...second.note, media: [ref('p2')] } };
  const moved = Object.values(await items());
  assert.deepEqual(moved, [{ has: ['crew-1'], off: ['p2'] }, { has: ['p2'], off: undefined }]);

  // Before Plot sends again, the crew takes its own off and puts p2 back.
  doc.markers.m = { ...first, note: { ...first.note, media: [ref('p1'), ref('p2')] } };
  doc.markers.n = second;
  assert.deepEqual(Object.values(await items()), [{ has: ['p2'], off: ['crew-1'] }, { has: [], off: ['p2'] }]);

  // Plot's next job has it all as the crew does: no more to tell.
  doc.sentAt = { 'job-1': 'two' };
  assert.deepEqual(await items(), {});
});
