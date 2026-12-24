// KAL-977: what a device loses when Survey makes a new job file from a Project
// (Send to Plot, Send to Walkthru) and the other app reads it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { exportSurveyJob } from '../src/suite/surveyJobExport.js';
import { jobToWalk, openJobFile } from '../src/suite/jobPackage.js';
import { buildWalkMarkers } from '../src/suite/walkthruHandoff.js';
import { checklistLabelsFrom } from '../src/suite/jobReturn.js';

const bounds = { x: 20, y: 40, width: 10, height: 10 };
const marker = (id, extra) => ({ id, name: id, pageNumber: 1, bounds, ...extra });
async function manifestOf(markers, { pageLocations, ...options } = {}) {
  const blob = await exportSurveyJob({
    project: { id: 'p', name: 'Job' }, documents: [{ id: 'doc', name: 'Plan.pdf' }],
    pageSizes: async () => (index) => (index <= 2 ? { width: 100, height: 200 } : null),
    categoryOf: () => null,
    readDocument: async () => ({ pdf: new Blob(['PDF']), markers, annotationsByPage: {}, pageLocations }),
    ...options,
  });
  return (await openJobFile(await blob.arrayBuffer())).manifest;
}

test('a page says its Building, Wing and Floor, since Plot keeps them there', async () => {
  const markers = {
    gone: marker('gone', { deleted: true, building: 'Old' }), a: marker('a'),
    b: marker('b', { building: 'Main', floor: '1' }), c: marker('c', { pageNumber: 2, building: 'Annex', floor: '2' }),
  };
  const { pages } = await manifestOf(markers, { pageLocations: { 2: { building: 'Main', wing: 'West', floor: '3' } } });
  const place = ({ building, wing, floor }) => ({ building, wing, floor });
  assert.deepEqual(pages.map(place), [{ building: 'Main', wing: undefined, floor: '1' }, { building: 'Main', wing: 'West', floor: '3' }]);
  const bare = await manifestOf({ a: marker('a') });
  assert.ok(bare.pages.every((page) => !('building' in page) && !('wing' in page) && !('floor' in page)));
});

test('a Category that came with a job and is in no template goes back by its name', async () => {
  const walk = jobToWalk({ pages: [{ pageId: 'P01' }], items: [{ suiteId: 's', tag: 'CAM-1', pageId: 'P01', position: { x: 0.5, y: 0.5 }, library: { categoryName: 'Cameras' } }] });
  const { markers } = buildWalkMarkers({ nodes: walk.floors[0].nodes, nodeTypes: walk.nodeTypes, keepWaiting: true, newId: () => 'a', pageSize: () => ({ width: 100, height: 200 }) });
  const { items } = await manifestOf({
    ...markers, b: marker('b', { categoryId: 'mine' }),
    // From before KAL-1005: the name is only in the id.
    c: marker('c', { categoryId: 'suite:name:Door', moduleId: 'suite-transfer' }),
  });
  assert.deepEqual(items.map((item) => item.library.categoryName), ['Cameras', 'Survey marker', 'Door']);
});

test('checklist answers go out with their words, not the line ids', async () => {
  const templates = [{ modules: [{ id: 'm', categories: [{ id: 'k', checklist: [{ id: 'q1', text: 'Is it mounted?' }] }] }] }];
  const { items } = await manifestOf(
    { a: marker('a', { moduleId: 'm', categoryId: 'k', checklistResponses: { q1: { selection: 'Y' } } }) },
    { checklistLabelOf: checklistLabelsFrom(templates) },
  );
  assert.equal(items[0].checklist, 'Is it mounted?: Y');
  assert.deepEqual(items[0].checklistAnswers, [{ id: 'q1', label: 'Is it mounted?', selection: 'Y' }]);
});

test('Send to Plot gives the export the checklist words and the page places', () => {
  const dashboard = fs.readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  const call = dashboard.slice(dashboard.indexOf('blob = await exportSurveyJob({'), dashboard.indexOf('return uploadSuiteTransfer({'));
  assert.match(call, /checklistLabelOf: checklistLabelsFrom\(templates\)/);
  assert.match(call, /pageLocations: handle\.getMeta\(SUITE_PAGE_LOCATIONS_META_KEY\)/);
});
