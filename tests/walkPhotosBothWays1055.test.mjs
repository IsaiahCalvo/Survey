// KAL-1055: one walk goes to Plot and straight to Survey. Its photos are followed on both roads, beside the
// ones the crew takes, moves and deletes.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { openDeviceMedia } from '../src/suite/deviceMedia.js';
import { jobMediaSaid, jobToWalk } from '../src/suite/jobPackage.js';
import { buildPlotReturn } from '../src/suite/plotReturn.js';
import { buildWalkMarkers } from '../src/suite/walkthruHandoff.js';

const PAGE = { width: 1224, height: 792, rotation: 0 };
const at = (hour) => `2026-12-31T0${hour}:00:00.000Z`;
const template = { id: 't1', modules: [{ id: 'm1', categories: [{ id: 'c-cam', name: 'Camera', checklist: [] }] }] };
const DEVICES = ['dev-1', 'dev-2'];
const PLOT_HAS = { 'dev-1': ['C-1', 'B01', 'job-1-0'], 'dev-2': ['C-2', 'B01', 'job-1-1'] };

/** One drawing with two devices. `walk` and `plot` send what each has on them now, `said` what Plot last heard from the walk. */
function drawing() {
  const doc = {
    documentId: 'd', name: 'Job - B01.pdf', filePath: 'd', markers: {}, importedMarkups: null, sentToPlot: null, measureScales: null, marks: {}, ownPages: null, versions: [], sentAt: {},
    plotJob: { jobId: 'job-1', name: 'Job', pages: [{ pageNumber: 1, pageId: 'B01', page: PAGE }], devices: PLOT_HAS },
  };
  const send = async (jobId, sentAt, has, said) => {
    const fromPlot = jobId === 'job-1';
    const nodes = DEVICES.map((suiteId, n) => ({
      id: `${jobId}-${n}`, suite_device_id: suiteId, node_type_id: 'nt', page_index: 0, x_pct: 0.2 + n / 10, y_pct: 0.5, title: `C-${n + 1}`, location: '', notes: '',
      origin_page_id: fromPlot ? 'B01' : null, ...(said ? { walk_said: { id: 'walk-1', at: said.at, location: '', note: '', media: said.has[n], mediaAt: said.at } } : {}),
    }));
    const { markers } = buildWalkMarkers({
      nodes, nodeTypes: [{ id: 'nt', name: 'Camera' }], template, moduleId: 'm1', categoryFor: { nt: 'c-cam' }, pageSize: () => PAGE,
      existingMarkers: doc.markers, newId: () => `m${Object.keys(doc.markers).length}-${Math.random()}`, jobId, walkCameAt: doc.sentAt,
      newToJob: () => fromPlot && !doc.sentAt[jobId], fromWalkApp: !fromPlot, thisWalk: fromPlot ? null : { id: jobId, at: sentAt }, plotDevices: !fromPlot && doc.sentAt['job-1'] ? PLOT_HAS : null,
    });
    doc.markers = { ...doc.markers, ...markers };
    const ids = [...new Set(has.flat())];
    const media = await openDeviceMedia({
      jobId, photos: DEVICES.flatMap((suiteId, n) => has[n].map((key) => ({ key, file: `media/${key}.jpg`, suiteId }))), read: async () => new Blob(['x']),
      said: jobMediaSaid({ items: DEVICES.map((suiteId, n) => ({ suiteId, mediaIds: has[n] })), media: ids.map((mediaId) => ({ mediaId, kind: 'photo', file: `media/${mediaId}.jpg` })), mediaLeftOut: [] }),
      upload: async ({ mediaId }) => ({ id: mediaId, sourceId: mediaId, kind: 'photo', bucket: 'survey-media', path: mediaId }),
    });
    await media.attach({ documentId: 'd', markers: doc.markers });
    doc.sentAt = { ...doc.sentAt, [jobId]: sentAt };
  };
  const of = (suiteId) => Object.values(doc.markers).find((marker) => marker.suiteId === suiteId);
  const photos = (marker) => (marker.note?.media || []).map((item) => item.sourceId || item.id);
  return {
    walk: (sentAt, has) => send('walk-1', sentAt, has),
    plot: (sentAt, has, said) => send('job-1', sentAt, has, said),
    on: () => DEVICES.map((id) => photos(of(id))),
    /** The crew gives a photo to the other device, or to none. */
    crew(photo, to = null) {
      const item = DEVICES.flatMap((id) => of(id).note?.media || []).find((one) => one.sourceId === photo);
      for (const id of DEVICES) {
        const marker = of(id);
        const left = (marker.note?.media || []).filter((one) => one !== item);
        marker.note = { ...marker.note, media: id === to ? [...left, item] : left };
      }
    },
    async back() {
      const openDoc = async () => ({ getMeta: () => doc.sentToPlot, setMeta: (_key, value) => { doc.sentToPlot = structuredClone(value); } });
      const blob = await buildPlotReturn({ known: { id: 'job-1', name: 'Job' }, documents: [doc], libraryOf: () => null, templates: [], openDoc, readMedia: async () => new Blob(['photo']) });
      if (!blob) return null;
      const pack = JSON.parse(await (await JSZip.loadAsync(await blob.arrayBuffer())).file('package.json').async('string'));
      return { items: Object.fromEntries(pack.items.map((item) => [item.suiteId, { has: item.mediaIds, off: item.mediaOff }])), walkMedia: pack.walkMedia };
    },
  };
}

test('Plot hears which photos a walk brought straight here, and which of them the crew took off', async () => {
  const one = drawing();
  await one.plot(at(1), [['p1'], []], { at: at(1), has: [['p1'], []] });
  await one.walk(at(2), [['p1', 'p2'], ['p3']]);
  one.crew('p3');
  const { walkMedia } = await one.back();
  assert.deepEqual(walkMedia, [{ id: 'walk-1', sentAt: at(2), devices: { 'dev-1': { ids: ['p1', 'p2'] }, 'dev-2': { ids: ['p3'], off: ['p3'] } } }]);
});

test('a photo of the walk\u2019s that the crew moves is told at once, and one the walk moves is not the crew\u2019s', async () => {
  const one = drawing();
  await one.plot(at(1), [[], []], { at: at(1), has: [[], []] });
  await one.walk(at(2), [['p1', 'p2'], []]);
  one.crew('p1', 'dev-2');
  assert.deepEqual((await one.back()).items, { 'dev-1': { has: [], off: ['p1'] }, 'dev-2': { has: ['p1'], off: undefined } });

  const two = drawing();
  await two.plot(at(1), [['p1'], []], { at: at(1), has: [['p1'], []] });
  await two.walk(at(2), [[], ['p1']]);
  assert.deepEqual(two.on(), [[], ['p1']]);
  assert.equal((await two.back())?.items['dev-1'], undefined);
});

test('a photo of the walk\u2019s that the crew moves, tells, and moves back goes back in Plot too', async () => {
  const one = drawing();
  await one.plot(at(1), [['p1'], []], { at: at(1), has: [['p1'], []] });
  await one.walk(at(2), [['p1'], []]);
  one.crew('p1', 'dev-2');
  await one.back();
  await one.plot(at(3), [[], ['p1']], { at: at(1), has: [['p1'], []] });
  one.crew('p1', 'dev-1');
  assert.deepEqual((await one.back()).items, { 'dev-1': { has: ['p1'], off: undefined }, 'dev-2': { has: [], off: ['p1'] } });
});

test('an older list in Plot\u2019s job brings back nothing the walk moved or deleted since', async () => {
  const one = drawing();
  await one.walk(at(1), [['p1', 'p2'], []]);
  await one.walk(at(3), [[], ['p1']]);
  await one.plot(at(4), [['p1', 'p2'], []], { at: at(1), has: [['p1', 'p2'], []] });
  assert.deepEqual(one.on(), [[], ['p1']]);
  // The same when Survey never had the photo: the walk had deleted it before it came here.
  const two = drawing();
  await two.walk(at(3), [[], []]);
  await two.plot(at(4), [['p1'], []], { at: at(1), has: [['p1'], []] });
  assert.deepEqual(two.on(), [[], []]);
});

test('a newer list in Plot\u2019s job takes off what the walk took off, and the walk\u2019s next change follows', async () => {
  const one = drawing();
  await one.walk(at(1), [['p1', 'p2'], []]);
  await one.plot(at(3), [['p2'], ['p1']], { at: at(2), has: [['p2'], ['p1']] });
  assert.deepEqual(one.on(), [['p2'], ['p1']]);
  await one.walk(at(4), [['p2'], []]);
  assert.deepEqual(one.on(), [['p2'], []]);
});

test('a job file says when the walk sent the photos Plot has, though they came by way of Survey', () => {
  const read = (over) => jobToWalk({
    format: 'kalvoe.job', version: 1, sourceApp: 'plot', exportedAt: at(5),
    job: { suiteJobId: 'job-1', name: 'School', walkIds: ['walk-1'], walkSentAt: [at(1)], source: { app: 'plot', nativeId: 'job-1' }, ...over },
    pages: [{ pageId: 'B01', file: 'pages/B01.pdf', pageIndex: 0, widthPt: 612, heightPt: 792, title: 'B01 First Floor', source: { app: 'plot', nativeId: 's1' } }],
    items: [{ suiteId: 'dev-1', tag: 'C-1', library: { categoryName: 'Camera' }, pageId: 'B01', position: { x: 0.5, y: 0.5 }, mediaIds: [], walk: { from: 0, media: ['p1'] }, source: { app: 'plot', nativeId: 'd1' } }],
    annotations: [], media: [],
  }).floors[0].nodes[0].walk_said;
  assert.deepEqual(read({}), { id: 'walk-1', at: at(1), location: '', note: '', media: ['p1'], mediaAt: at(1) });
  assert.equal(read({ walkMediaAt: [at(4)] }).mediaAt, at(4));
});
