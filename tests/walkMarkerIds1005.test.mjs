// KAL-1005: two imports of one walk at the same moment give each device one marker.
import assert from 'node:assert/strict';
import test from 'node:test';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';

const template = { modules: [{ id: 'm1', categories: [{ id: 'c-cam', name: 'Camera' }] }] };
const node = (id, x, suite = id) => ({ id, page_index: 0, x_pct: x, y_pct: 0.5, node_type_id: 'nt', title: id, suite_device_id: suite });
const walkOf = (nodes) => ({
  walk: { id: 'w1', name: 'Walk' }, nodeTypes: [{ id: 'nt', name: 'Camera' }],
  floors: [{ id: 'f1', name: 'Walk', asset: { format: 'pdf', storage_path: 'plan.pdf' }, nodes }],
});
let made = 0;
/** One import into a document that holds `before`; what it writes. */
async function send(before, nodes, documentId = 'doc-1') {
  let after = null;
  await sendWalkToProject({
    supabase: {}, walk: walkOf(nodes), template, moduleId: 'm1', categoryFor: { nt: 'c-cam' }, keepWaiting: true,
    addPdfToProject: async () => ({ id: documentId }),
    pageSizes: async () => () => ({ width: 1000, height: 500, rotation: 0 }),
    openDoc: async () => ({ getSurveyMarkers: () => structuredClone(before), applySurveyMarkers: (markers) => { after = markers; } }),
    download: async () => ({ data: new Blob(['%PDF-1.4']), error: null }),
    newId: () => `random-${made += 1}`,
  });
  return after;
}

test('two tabs that import at once write the same markers, a copied node too', async () => {
  const nodes = [node('a', 0.1), node('b', 0.2), node('b2', 0.3, 'b')];
  const [one, two] = [await send({}, nodes), await send({}, nodes)];
  assert.equal(Object.keys({ ...one, ...two }).length, 3);
  assert.deepEqual(Object.keys(one).sort(), Object.keys(two).sort());
  for (const [key, marker] of Object.entries(one)) assert.equal(marker.id, key);
  // Another document, or a device added later, takes an id of its own.
  assert.equal(Object.keys({ ...one, ...await send({}, nodes, 'doc-2') }).length, 6);
  const later = await send(one, [...nodes, node('b3', 0.4, 'b')]);
  assert.equal(Object.keys(later).length, 4);
  for (const key of Object.keys(one)) assert.ok(later[key]);
});

test('a device that came in twice before is one again, unless someone worked on either', async () => {
  const nodes = [node('a', 0.1)];
  const [[key, marker]] = Object.entries(await send({}, nodes));
  const twice = (change = {}) => ({ [key]: marker, old: { ...marker, id: 'old', changedDate: '2026-01-01', ...change } });
  assert.deepEqual(Object.keys(await send(twice(), nodes)), [key]);
  for (const change of [
    { checklistResponses: { i1: { value: 'Yes' } } },
    { bounds: { ...marker.bounds, x: 1 } },
    { note: { media: [{ mediaId: 'p' }] } },
    { changedBy: 'someone' },
  ]) assert.equal(Object.keys(await send(twice(change), nodes)).length, 2);
  // A node copied in the walk has two markers with one shared id: both stay.
  assert.equal(Object.keys(await send(twice(), [node('a', 0.1), node('a2', 0.1, 'a')])).length, 2);
});
