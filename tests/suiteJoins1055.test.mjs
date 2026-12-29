// What the field does to a Plot job's devices reaches Plot and stays done
// (KAL-1055): a device deleted in Survey stays out when the job comes again and
// Plot is told, and a changed Building, Wing or Floor goes back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { jobToWalk, joinJobResults } from '../src/suite/jobPackage.js';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';
import { PLOT_JOB_META } from '../src/suite/walkthruHandoff.js';
import { plotReturnManifest, readReturnDocuments } from '../src/suite/plotReturn.js';
import { deletedJobDevices } from '../src/suite/walkSheets.js';
import { arrivalWords, walkNoteOf } from '../src/suite/suiteArrival.js';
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
      getSurveyMarkers: () => doc.markers, applySurveyMarkers: (next) => { doc.markers = next; }, getByPage: () => ({}),
      getMeta: (key) => doc.meta[key] ?? null, setMeta: (key, value) => { doc.meta[key] = value; },
    };
  };
  const files = () => [...docs.values()].map((doc) => ({ id: doc.id, markers: doc.markers, plotJob: doc.meta[PLOT_JOB_META] || null }));
  const bring = (job) => sendWalkToProject({
    supabase: null, walk: jobToWalk(job, []), template, moduleId: 'm1', categoryFor: { 'entry:e-cam': 'c-cam' },
    deletedHere: deletedJobDevices(files(), 'job-1'),
    download: async () => ({ data: new Blob(['pdf']), error: null }),
    addPdfToProject: async (_file, name) => {
      const id = name.includes('B01') ? 'doc-1' : 'doc-2';
      if (!docs.has(id)) docs.set(id, { id, name, file_path: `${id}.pdf`, markers: {}, meta: {} });
      return { id };
    },
    pageSizes: async () => (at) => (at === 1 ? PAGE : null), openDoc, newId: () => `id-${++n}`,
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
  const ids = () => [...docs.values()].flatMap((doc) => Object.values(doc.markers).map((marker) => marker.suiteId)).sort();
  return { docs, bring, keyOf, sendBack, ids };
}

test('a device deleted in Survey stays out when the job comes again, and Plot is told', async () => {
  const p = project();
  await p.bring(plotJob());
  assert.equal((await p.sendBack()).removed, undefined);
  const key = p.keyOf('doc-1', 'cam-2');
  const kept = p.docs.get('doc-1').markers[key];
  delete p.docs.get('doc-1').markers[key];

  const back = await p.sendBack();
  assert.deepEqual(back.removed, [{ suiteId: 'cam-2', tag: 'C-1-02', pageId: 'B01' }]);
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
