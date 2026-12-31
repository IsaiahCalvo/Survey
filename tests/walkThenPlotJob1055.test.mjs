// KAL-1055: a walk goes to Survey, and later the Plot job made from it. Each
// drawing, device and mark is there once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { jobToWalk } from '../src/suite/jobPackage.js';
import { buildReturnManifest, JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { openJobSheets } from '../src/suite/jobSheets.js';
import { markPrint } from '../src/suite/surveyMarkup.js';
import { deviceHomes, openWalkSheets } from '../src/suite/walkSheets.js';
import { buildWalkMarkers } from '../src/suite/walkthruHandoff.js';
import { suiteFieldsFromRowData } from '../src/survey/suiteMarkerFields.js';

const pdf = async (pages) => {
  const doc = await PDFDocument.create();
  for (let n = 0; n < pages; n += 1) doc.addPage([100 + n, 100]);
  return new Blob([await doc.save()]);
};
const marker = (suiteId, pageNumber = 1) => ({ suiteId, pageNumber, suiteOrigin: { page: {} }, suiteWalkBaseline: {} });
const file = (id, name, ids, more = {}) => ({
  id, name, file_path: id, markupJobs: [], plotJob: null, walkDevices: { 'walk-1': {} },
  markers: Object.fromEntries(ids.map((one, n) => [`${id}-${n}`, typeof one === 'string' ? marker(one) : one])), ...more,
});
const floor = (...ids) => ({ nodes: ids.map((id) => ({ suite_device_id: id })) });

async function placeOf(files, sheets, pagesIn = {}) {
  const place = await openJobSheets({
    supabase: null, projectId: null, jobId: 'job-1', jobName: 'School', files, sure: true,
    readMarks: async (id) => files.find((one) => one.id === id),
    readFile: async (path) => pdf(pagesIn[path] || 1),
    sheets: sheets.map(([name, on]) => ({ name, floor: on })),
  });
  return Promise.all(sheets.map(async ([, on]) => (await place(on, await pdf(1))).document?.id || null));
}

test('a sheet with another title takes the place of the walk drawing its devices are on', async () => {
  const files = [file('w1', 'School - High School 1.pdf', ['a', 'b', 'c']), file('w2', 'School - Roof.pdf', ['d', 'e'])];
  assert.deepEqual(await placeOf(files, [
    ['School - A01 Cover.pdf', floor()],
    ['School - B02 High School 1 \u2014 Basement.pdf', floor('a', 'b', 'c', 'new')],
    ['School - B03 High School 5.pdf', floor('d', 'e')],
  ]), [null, 'w1', 'w2']);
});

test('one shared device, another job, or a file of more pages does not take the place', async () => {
  const sheet = [['School - B02 Basement.pdf', floor('a', 'b', 'c')]];
  assert.deepEqual(await placeOf([file('w1', 'School - Yard.pdf', ['a', 'x', 'y'])], sheet), [null]);
  assert.deepEqual(await placeOf([file('w1', 'Copy.pdf', ['a', 'b', 'c'], { plotJob: { jobId: 'job-2' } })], sheet), [null]);
  assert.deepEqual(await placeOf([file('w1', 'School - Plans.pdf', ['a', 'b', marker('c', 2)])], sheet), [null]);
  assert.deepEqual(await placeOf([file('w1', 'School - Plans.pdf', ['a', 'b', 'c'])], sheet, { w1: 3 }), [null]);
  // Survey's own marker with the id typed on it was not brought by the walk.
  assert.deepEqual(await placeOf([file('w1', 'School - Plans.pdf', [{ suiteId: 'a', pageNumber: 1 }])], [['School - B02 Basement.pdf', floor('a')]]), [null]);
});

test('devices on a walk file that stays move to the Plot sheets, for a Plot job only', () => {
  const files = [file('w1', 'School - Plans.pdf', ['a', marker('b', 2)]), file('p2', 'Copy.pdf', ['c'], { plotJob: { jobId: 'job-2' } })];
  assert.deepEqual([...deviceHomes(files, 'job-1', { fromPlot: true }).keys()], ['a', 'b']);
  assert.equal(deviceHomes(files, 'job-1').size, 0);
});

const PAGE = { width: 612, height: 792, rotation: 0 };
function page() {
  let byPage = {}; const meta = {}; let made = 0;
  const handle = { getByPage: () => byPage, applyByPage: (next) => { byPage = { ...byPage, ...next }; }, getMeta: (key) => meta[key] || null, setMeta: (key, value) => { meta[key] = value; } };
  const bring = (jobId, mark) => importJobMarkups({
    handle, floor: { markups: [{ pageNumber: 1, mark: { pageId: jobId, shape: 'rectangle', color: '#ff0000', style: { width: 2 }, ...mark } }] }, pageSize: () => PAGE, jobId, newId: () => `new-${made += 1}`,
  }).marks;
  return { bring, objects: () => byPage[1]?.objects || [], set: (objects) => { byPage = { 1: { objects } }; }, meta };
}
const atTop = { points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.2 }] };
const lower = { points: [{ x: 0.2, y: 0.5 }, { x: 0.4, y: 0.6 }] };

test('a mark the walk brought moves to its spot on the Plot sheet, and is there once', () => {
  const { bring, objects, meta } = page();
  assert.equal(bring('walk-1', { id: 'm1', ...atTop }), 1);
  const [{ id, top }] = objects();
  assert.equal(bring('job-1', { id: 'field-mark-m1', ...lower }), 0);
  assert.deepEqual(objects().map((one) => one.id), [id]);
  assert.ok(objects()[0].top > top + 200);
  assert.deepEqual(meta[JOB_MARKUPS_META].map((entry) => [entry.jobId, entry.id]), [['walk-1', id], ['job-1', id]]);
  assert.equal(bring('job-1', { id: 'field-mark-m1', ...lower }), 0);
  assert.equal(objects().length, 1);
});

test('a walk mark deleted in Survey stays out when the Plot job comes', () => {
  const { bring, objects, set } = page();
  bring('walk-1', { id: 'm1', ...atTop });
  set([]);
  assert.equal(bring('job-1', { id: 'field-mark-m1', ...lower }), 0);
  assert.equal(objects().length, 0);
});

test('a walk mark moved or recoloured in Survey stays so when the Plot job comes, and Plot can see that it changed', () => {
  const { bring, objects, set, meta } = page();
  bring('walk-1', { id: 'm1', ...atTop });
  const [drawn] = objects();
  set([{ ...drawn, left: drawn.left + 40, stroke: '#00aa00' }]);
  const plots = { id: 'field-mark-m1', ...lower };
  assert.equal(bring('job-1', plots), 0);
  assert.deepEqual(objects().map(({ id, left, stroke }) => ({ id, left, stroke })), [{ id: drawn.id, left: drawn.left + 40, stroke: '#00aa00' }]);
  const entry = meta[JOB_MARKUPS_META].find(({ jobId }) => jobId === 'job-1');
  assert.equal(entry.id, drawn.id);
  assert.notEqual(entry.print, markPrint(objects()[0], PAGE));
  bring('job-1', plots);
  assert.equal(objects().length, 1);
  assert.equal(objects()[0].stroke, '#00aa00', 'and when it comes again');
});

test('a dash or an opacity given to a walk mark in Survey is there for Plot to see, though the mark sits where it sat', () => {
  for (const look of [{ strokeDashArray: [6, 4] }, { opacity: 0.4 }]) {
    const { bring, objects, set, meta } = page();
    bring('walk-1', { id: 'm1', ...atTop });
    set([{ ...objects()[0], ...look }]);
    assert.equal(bring('job-1', { id: 'field-mark-m1', ...atTop }), 0);
    const [now] = objects();
    for (const [name, value] of Object.entries(look)) assert.deepEqual(now[name], value);
    assert.notEqual(meta[JOB_MARKUPS_META].find(({ jobId }) => jobId === 'job-1').print, markPrint(now, PAGE));
  }
});

test('a dash the designer gave a walk mark in Plot shows here when Plot says it changed it, unless the crew changed the mark', () => {
  const plots = { id: 'field-mark-m1', ...atTop, style: { width: 2, dash: 'dashed' } };
  const dashed = ({ strokeDashArray }) => Boolean(strokeDashArray?.length);
  const { bring, objects } = page();
  bring('walk-1', { id: 'm1', ...atTop });
  const [{ id }] = objects();
  assert.equal(bring('job-1', { ...plots, changedHere: true }), 0);
  assert.deepEqual(objects().map((one) => [one.id, dashed(one)]), [[id, true]]);
  const crew = page();
  crew.bring('walk-1', { id: 'm1', ...atTop });
  crew.set([{ ...crew.objects()[0], stroke: '#00aa00' }]);
  crew.bring('job-1', { ...plots, changedHere: true });
  assert.deepEqual(crew.objects().map((one) => [one.stroke, dashed(one)]), [['#00aa00', false]]);
});

const note = (bring, set, objects, { here, plot }) => {
  bring('walk-1', { id: 'm1', shape: 'text', text: 'Core here', ...atTop });
  if (here) set(objects().map((one) => ({ ...one, text: here })));
  return bring('job-1', { id: 'field-mark-m1', shape: 'text', text: plot || 'Core here', ...lower });
};

test('words changed on a walk mark in Survey stay when Plot has the walk\u2019s words still', () => {
  const { bring, objects, set, meta } = page();
  assert.equal(note(bring, set, objects, { here: 'Core here at 9 AM' }), 0);
  assert.deepEqual(objects().map((one) => one.text), ['Core here at 9 AM']);
  const entry = meta[JOB_MARKUPS_META].find(({ jobId }) => jobId === 'job-1');
  assert.notEqual(entry.print, markPrint(objects()[0], PAGE), 'so Plot is asked');
});

test('words only Plot changed take the place of the walk\u2019s', () => {
  const { bring, objects, set } = page();
  assert.equal(note(bring, set, objects, { plot: 'Core moved' }), 0);
  assert.deepEqual(objects().map((one) => one.text), ['Core moved']);
});

test('words changed in Survey and in Plot stay beside each other', () => {
  const { bring, objects, set } = page();
  assert.equal(note(bring, set, objects, { here: 'Core here at 9 AM', plot: 'Core moved' }), 1);
  assert.deepEqual(objects().map((one) => one.text), ['Core here at 9 AM', 'Core moved']);
  assert.equal(new Set(objects().map((one) => one.id)).size, 2);
});

test('a drawing filled before words were kept still has both when they differ', () => {
  const { bring, objects, set, meta } = page();
  bring('walk-1', { id: 'm1', shape: 'text', text: 'Core here', ...atTop });
  meta[JOB_MARKUPS_META] = meta[JOB_MARKUPS_META].map(({ words: _words, ...entry }) => entry);
  set(objects().map((one) => ({ ...one, text: 'Core here at 9 AM' })));
  assert.equal(bring('job-1', { id: 'field-mark-m1', shape: 'text', text: 'Core here', ...lower }), 1);
  assert.equal(objects().length, 2);
});

// The walk comes again after its Plot job.
const TEMPLATE = { id: 't1', modules: [{ id: 'm1', categories: [{ id: 'c1', name: 'Camera', checklist: [] }] }] };
const arrive = ({ title, location = null, note = '', from, page }, existing = {}, plotDevices = null) => buildWalkMarkers({
  nodes: [{ suite_device_id: 'cam', title, location, node_type_id: 'n1', ...(note ? { note } : {}), x_pct: 0.5, y_pct: 0.5, page_index: 0, ...(page ? { origin_page_id: page } : {}) }],
  nodeTypes: [{ id: 'n1', name: 'Camera' }], template: TEMPLATE, moduleId: 'm1', categoryFor: { n1: 'c1' },
  pageSize: () => PAGE, existingMarkers: existing, newId: () => 'k1', now: 'now', fromWalkApp: from === 'walk', plotDevices,
}).markers;
const PLOT_HAS = { cam: ['C-1-01', 'B02'] };

test('the walk sent again, unchanged, leaves the designer\u2019s name and Location', () => {
  const walk = { title: 'Cam 1', location: 'Lobby', from: 'walk', page: 'P01' };
  const plot = { title: 'C-1-01', location: 'North lobby', from: 'plot', page: 'B02' };
  const both = arrive(plot, arrive(walk));
  assert.deepEqual([both.k1.name, both.k1.location], ['C-1-01', 'North lobby']);
  assert.deepEqual(arrive(walk, both, PLOT_HAS).k1, both.k1);
  // The words the walk said last are kept when the marker is saved.
  assert.equal(suiteFieldsFromRowData(both.k1).suiteWalkBaseline.walk.location, 'Lobby');
});

test('a Location the walk did change shows, stays when the job comes again, and still counts as new for Plot', () => {
  const walk = { title: 'Cam 1', location: 'Lobby', from: 'walk', page: 'P01' };
  const plot = { title: 'C-1-01', location: 'Lobby', from: 'plot', page: 'B02' };
  const both = arrive(plot, arrive(walk));
  const late = arrive({ ...walk, title: 'Cam one', location: 'Roof' }, both, PLOT_HAS);
  assert.deepEqual([late.k1.name, late.k1.location, late.k1.suiteWalkBaseline.location], ['C-1-01', 'Roof', 'Lobby']);
  assert.equal(late.k1.suiteOrigin.pageId, 'B02');
  assert.equal(arrive(plot, late).k1.location, 'Roof');
  // Plot took it, and then changed it: Plot's word counts again.
  const taken = arrive({ ...plot, location: 'Roof' }, late);
  assert.equal(arrive({ ...plot, location: 'Roof, east' }, taken).k1.location, 'Roof, east');
});

test('a device Plot has on another sheet stays there when the walk comes again', async () => {
  const files = [
    file('p1', 'School - B02 Basement.pdf', ['a', 'b'], { plotJob: { jobId: 'job-1' } }),
    file('p2', 'School - B03 Yard.pdf', ['c'], { plotJob: { jobId: 'job-1' } }),
  ];
  const place = openWalkSheets({ files, readFile: async () => pdf(1) });
  const node = (id) => ({ suite_device_id: id, page_index: 0 });
  const parts = await place({ floor: {}, name: 'School - High School 1.pdf', blob: await pdf(1), nodes: ['a', 'b', 'c', 'new'].map(node), pageLocations: [{ page_index: 0, building: 'Main' }] });
  assert.deepEqual(parts.map((part) => [part.document.id, part.nodes.map((one) => one.suite_device_id), part.pageLocations.length]), [['p1', ['a', 'b', 'new'], 1], ['p2', ['c'], 0]]);
});

// One walk goes to Plot, and by itself to Survey too.
const W = 'walk-1';
const at = (n) => `2026-12-30T12:00:0${n}.000Z`;
const passing = ({ from, title = 'C-1-01', location = null, note = '', said = null, taken = null, sent = null }, existing = {}, more = {}) => {
  const { markers } = buildWalkMarkers({
    nodes: [{ id: from === 'walk' ? 'cam' : 'dev-1', suite_device_id: 'cam', title, location, node_type_id: 'n1', ...(note ? { notes: [note] } : {}), x_pct: 0.5, y_pct: 0.5, page_index: 0,
      ...(from === 'plot' ? { origin_page_id: 'B02' } : {}), ...(said ? { walk_said: { id: W, location: '', note: '', ...said } } : {}), ...(taken ? { taken } : {}) }],
    nodeTypes: [{ id: 'n1', name: 'Camera' }], template: TEMPLATE, moduleId: 'm1', categoryFor: { n1: 'c1' },
    pageSize: () => PAGE, existingMarkers: existing, newId: () => 'k1', now: 'now', fromWalkApp: from === 'walk', plotDevices: from === 'walk' && existing.k1?.suiteOrigin ? PLOT_HAS : null,
    thisWalk: from === 'walk' ? { id: W, at: sent } : null, newToJob: () => !existing.k1?.suiteOrigin, ...more,
  });
  // As it is saved and read again.
  return { k1: { ...markers.k1, ...suiteFieldsFromRowData(markers.k1) } };
};
const crewWrites = ({ k1 }, note) => ({ k1: { ...k1, note: { text: note } } });

test('a walk\u2019s old word doesn\u2019t go over the crew\u2019s newer one, once Plot brought both here', () => {
  const start = passing({ from: 'plot', location: 'Lobby' }, passing({ from: 'walk', location: 'Lobby', sent: at(1) }));
  const byPlot = passing({ from: 'plot', location: 'Roof', note: 'High', said: { at: at(2), location: 'Roof', note: 'High' } }, start, { walkCameAt: { [W]: at(1) } });
  // The crew changes both, and Plot takes them.
  const back = passing({ from: 'plot', location: 'Yard', note: 'Low', said: { at: at(2), location: 'Roof', note: 'High' } }, byPlot, { walkCameAt: { [W]: at(1) } });
  const { k1 } = passing({ from: 'walk', location: 'Roof', note: 'High', sent: at(3) }, back);
  assert.deepEqual([k1.location, k1.note.text], ['Yard', 'Low']);
  // A word the walk changes after that is news.
  assert.equal(passing({ from: 'walk', location: 'Attic', note: 'High', sent: at(4) }, back).k1.location, 'Attic');
});

test('a note of two parts from the walk is the same note, with or without the blank line Plot leaves out', () => {
  const start = passing({ from: 'plot', note: 'One\nTwo', said: { at: at(2), note: 'One\nTwo' } }, passing({ from: 'walk', note: 'One', sent: at(1) }), { walkCameAt: { [W]: at(1) } });
  assert.equal(passing({ from: 'walk', note: 'One\n\nTwo', sent: at(3) }, start).k1.note.text, 'One\nTwo');
});

test('a word the walk brought straight here gives way to Plot\u2019s, once Plot has heard the walk', () => {
  const start = passing({ from: 'plot' }, passing({ from: 'walk', sent: at(1) }));
  const walked = passing({ from: 'walk', location: 'Roof', note: 'High', sent: at(2) }, start);
  assert.deepEqual([walked.k1.location, walked.k1.note.text], ['Roof', 'High']);
  assert.deepEqual(walked.k1.suiteWalkBaseline.walk.brought, { location: { said: 'Roof', id: W, at: at(2) }, note: { said: 'High', id: W, at: at(2) } });
  // A job from before the walk came to Plot changes nothing here.
  const early = passing({ from: 'plot', said: { at: at(1) } }, walked);
  assert.deepEqual([early.k1.location, early.k1.note.text], ['Roof', 'High']);
  const late = passing({ from: 'plot', location: 'Room 4', note: 'By the door', said: { at: at(2), location: 'Roof', note: 'High' } }, early);
  assert.deepEqual([late.k1.location, late.k1.note.text], ['Room 4', 'By the door']);
  assert.equal(late.k1.suiteWalkBaseline.walk.brought, undefined);
  // What the crew wrote over the walk's note stands in for it.
  assert.equal(passing({ from: 'plot', note: 'High', said: { at: at(2), note: 'High' } }, crewWrites(walked, 'Low')).k1.note.text, 'Low');
});

test('Plot\u2019s own word in place of the one the walk brought goes on following Plot', () => {
  const walked = passing({ from: 'walk', location: 'Roof', sent: at(2) }, passing({ from: 'plot' }, passing({ from: 'walk', sent: at(1) })));
  // Plot took it by way of Survey, and the designer changed it.
  const designed = passing({ from: 'plot', location: 'Room 4', said: { at: at(1) }, taken: { location: { said: 'Roof', at: at(3) } } }, walked);
  assert.deepEqual([designed.k1.location, designed.k1.suiteWalkBaseline.walk.brought], ['Room 4', undefined]);
  // Then the walk itself comes to Plot, and the designer changes it once more.
  const next = passing({ from: 'plot', location: 'Room 5', said: { at: at(4), location: 'Roof' }, taken: { location: { said: 'Roof', at: at(3) } } }, designed);
  assert.equal(next.k1.location, 'Room 5');
});

test('the walk\u2019s next note takes the place of its last one', () => {
  const start = passing({ from: 'plot' }, passing({ from: 'walk', sent: at(1) }));
  const first = passing({ from: 'walk', note: 'High', sent: at(2) }, start);
  assert.equal(passing({ from: 'walk', note: 'Higher', sent: at(3) }, first).k1.note.text, 'Higher');
});

test('the crew\u2019s next note stands in for the one Plot took from it', () => {
  const start = passing({ from: 'plot' }, passing({ from: 'walk', sent: at(1) }));
  const taken = { notes: { said: 'First', at: at(4) } };
  const { suiteOrigin: spot } = start.k1;
  const toldPlot = { cam: { of: JSON.stringify(['C-1-01', '', spot.pageId, { x: spot.x, y: spot.y }]), told: { notes: ['First'] } } };
  const heard = (more) => passing({ from: 'plot', note: 'First', taken }, crewWrites(start, 'Second'), more).k1.note.text;
  assert.equal(heard({ toldPlot }), 'Second');
  // Another crew that never told it keeps both.
  assert.match(heard({ toldPlot: null }), /First[^]*Second/);
});

test('a job file says what the walk last told Plot, and Survey says back which words the walk brought straight here', () => {
  const manifest = {
    format: 'kalvoe.job', version: 1, sourceApp: 'plot', exportedAt: at(3),
    job: { suiteJobId: 'job-1', name: 'School', walkIds: ['walk-0', W], walkSentAt: ['', at(2)], source: { app: 'plot', nativeId: 'job-1' } },
    pages: [{ pageId: 'B02', file: 'pages/B02.pdf', pageIndex: 0, widthPt: 612, heightPt: 792, title: 'B02 First Floor', source: { app: 'plot', nativeId: 's1' } }],
    items: [['cam', { from: 1, location: 'Roof', note: 'High' }], ['cam-2', { from: 0, note: 'No time' }], ['cam-3', undefined]].map(([suiteId, walk], n) => ({
      suiteId, tag: `C-${n}`, library: { categoryName: 'Camera' }, pageId: 'B02', position: { x: 0.5, y: 0.5 }, mediaIds: [], ...(walk ? { walk } : {}), source: { app: 'plot', nativeId: `d${n}` },
    })),
    annotations: [], media: [],
  };
  const [{ nodes }] = jobToWalk(manifest).floors;
  assert.deepEqual(nodes.map((node) => node.walk_said), [{ id: W, at: at(2), location: 'Roof', note: 'High' }, undefined, undefined]);

  const start = passing({ from: 'plot' }, passing({ from: 'walk', sent: at(1) }));
  const back = (markers) => buildReturnManifest({ manifest, documents: [{ documentId: 'd', markers }] }).manifest.items.find((item) => item.suiteId === 'cam');
  assert.deepEqual([back(start).walk, back(start).walkSaid], [undefined, undefined]);
  assert.deepEqual(back(passing({ from: 'walk', location: 'Attic', sent: at(4) }, start)).walkSaid, { location: { said: 'Attic', id: W, at: at(4) } });
});

test('a word Plot took counts once, also after the drawing is saved and read again', () => {
  const taken = { location: { said: 'Roof', at: at(3) }, notes: { said: 'High', at: at(3) } };
  const heard = passing({ from: 'plot', location: 'Roof', note: 'High', taken }, passing({ from: 'plot', location: 'Roof', note: 'High' }));
  assert.deepEqual(heard.k1.suiteWalkBaseline.taken, { location: at(3), note: at(3) });
  // The crew writes the same words again later: that is new, and Plot's next ones don't go over them.
  const next = passing({ from: 'plot', location: 'Room 4', note: 'By the door', taken }, passing({ from: 'plot', location: 'Yard', note: 'Low', taken }, heard));
  assert.deepEqual([next.k1.location, next.k1.note.text], ['Room 4', 'By the door']);
  const again = passing({ from: 'plot', location: 'Room 5', taken }, { k1: { ...next.k1, location: 'Roof' } });
  assert.equal(again.k1.location, 'Roof');
});
