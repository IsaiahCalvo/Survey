// A walk that went to Survey and to Plot on its own: Survey's job file says which of the walk's pages, marks and devices each one is (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { openJobFile } from '../src/suite/jobPackage.js';
import { namesInWalk } from '../src/suite/sourcePages.js';
import { exportSurveyJob } from '../src/suite/surveyJobExport.js';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';

const PAGE = { width: 1000, height: 500 };
const node = (id, page, title) => ({ id, page_index: page, x_pct: 0.5, y_pct: 0.5, node_type_id: 'cam', title, suite_device_id: id });
const floor = (id, count, nodes, more = {}) => ({ id, name: id, page_count: count, asset: { format: 'pdf', storage_path: `${id}.pdf`, page_count: count }, nodes, ...more });
const walk = (floors, more = {}) => ({ walk: { id: 'walk', name: 'Office' }, nodeTypes: [{ id: 'cam', name: 'Camera' }], floors, ...more });

function survey(meta = {}) {
  const doc = { byPage: {}, markers: {}, meta };
  const handle = {
    getByPage: () => doc.byPage, applyByPage: (next) => { doc.byPage = next; },
    getSurveyMarkers: () => ({ ...doc.markers }), applySurveyMarkers: (next) => { doc.markers = { ...next }; },
    getMeta: (key) => structuredClone(doc.meta[key] ?? null), setMeta: (key, value) => { doc.meta[key] = structuredClone(value); },
    drain: async () => {}, flushSnapshot: async () => {}, destroy: async () => {},
  };
  let made = 0;
  const bring = (what) => sendWalkToProject({
    supabase: {}, walk: what, template: { entities: [], modules: [{ id: 'm', categories: [{ id: 'c', name: 'Camera' }] }] }, moduleId: 'm', categoryFor: { cam: 'c' },
    addPdfToProject: async () => ({ id: 'doc' }), openDoc: async () => handle, pageSizes: async () => () => PAGE,
    download: async () => ({ data: new Blob(['%PDF-1.4']), error: null }), newId: () => `new-${made += 1}`,
  });
  const file = async () => (await openJobFile(await (await exportSurveyJob({
    project: { id: 'p', name: 'Office' }, documents: [{ id: 'doc', name: 'Office.pdf' }], pageSizes: async () => (index) => (index <= 2 ? PAGE : null), categoryOf: () => 'Camera',
    readDocument: async () => ({ pdf: new Blob(['PDF']), markers: doc.markers, annotationsByPage: doc.byPage, inWalk: namesInWalk(handle.getMeta) }),
  })).arrayBuffer())).manifest;
  return { doc, handle, bring, file };
}
const from = (nativeId) => ({ app: 'walkthru', jobId: 'walk', nativeId });

test('a page goes out under the name the walk gives it, as Walkthru\u2019s own job file does', async () => {
  const one = survey();
  await one.bring(walk([floor('f1', 2, [node('a', 0, 'C-1'), node('b', 1, 'C-2')])]));
  assert.deepEqual((await one.file()).pages.map(({ cameFrom }) => cameFrom), [from('f1:0'), from('f1:1')]);
});

test('a duplicated walk\u2019s page keeps the first walk\u2019s name', async () => {
  const one = survey();
  await one.bring(walk([floor('f9', 1, [node('a', 0, 'C-1')], { copied_from: 'f1' })]));
  assert.deepEqual((await one.file()).pages[0].cameFrom, from('f1:0'));
});

test('a drawing from a Plot job, or made in Survey, says nothing of a walk', async () => {
  for (const [what, meta] of [[walk([floor('f1', 1, [node('a', 0, 'C-1')])], { source: 'Plot' }), {}], [walk([floor('f1', 1, [node('a', 0, 'C-1')], { cameFrom: { app: 'survey' } })]), {}]]) {
    const one = survey(meta);
    await one.bring(what);
    assert.ok((await one.file()).pages.every((page) => !('cameFrom' in page)));
  }
  assert.equal(namesInWalk((key) => ({ 'suite.walkPages': { walk: { 1: 'f1:0' } }, 'suite.plotJob': { id: 'job' } })[key]), null);
});

test('a device with no Tag in the walk goes out with none, until the crew names it', async () => {
  const one = survey();
  await one.bring(walk([floor('f1', 1, [node('a', 0, ''), node('b', 0, 'C-2')])]));
  const tags = async () => Object.fromEntries((await one.file()).items.map(({ suiteId, walkTag }) => [suiteId, walkTag]));
  assert.deepEqual(await tags(), { a: '', b: undefined });
  Object.values(one.doc.markers).find(({ suiteId }) => suiteId === 'a').name = 'C-9';
  assert.deepEqual(await tags(), { a: undefined, b: undefined });
});

test('a mark of the walk says whether the crew changed it, and which part', async () => {
  const one = survey();
  await one.bring(walk([floor('f1', 1, [node('a', 0, 'C-1')])]));
  let made = 0;
  importJobMarkups({
    handle: one.handle, pageSize: () => PAGE, jobId: 'walk', newId: () => `mark-${made += 1}`,
    floor: { markups: ['m1', 'm2'].map((id, n) => ({ pageNumber: 1, mark: { kind: 'markup', id, pageId: 'f1:0', shape: 'line', color: '#ff0000', points: [{ x: 0.1, y: 0.1 + n / 10 }, { x: 0.4, y: 0.2 + n / 10 }], style: { strokeWidth: 2 } } })) },
  });
  const said = async () => (await one.file()).annotations.map(({ cameFrom, untouched, changedParts }) => ({ cameFrom, untouched, changedParts }));
  const left = (id) => ({ cameFrom: { ...from(id) }, untouched: true, changedParts: undefined });
  assert.deepEqual(await said(), [left('m1'), left('m2')]);
  one.doc.byPage[1].objects[0].stroke = '#0000ff';
  assert.deepEqual(await said(), [{ cameFrom: from('m1'), untouched: undefined, changedParts: ['look'] }, left('m2')]);
});
