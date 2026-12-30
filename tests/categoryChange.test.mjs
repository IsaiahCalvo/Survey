// KAL-1055: a device that gets another Category after it was sent. It used to be passed over without a word.
import test from 'node:test';
import assert from 'node:assert/strict';
import { categoryRenames, namesByCategory, pickedCategory } from '../src/suite/categoryChange.js';
import { buildWalkMarkers } from '../src/suite/walkthruHandoff.js';
import { buildReturnManifest } from '../src/suite/jobReturn.js';
import { planSurveyMarkerTransfer } from '../src/utils/surveyMarkerTransfer.js';
import { suiteFieldsFromRowData } from '../src/survey/suiteMarkerFields.js';

const template = {
  id: 't1',
  modules: [{ id: 'm1', name: 'Security', categories: [
    { id: 'c-cam', name: 'Camera', libraryEntryId: 'lib-cam', checklist: [{ id: 'q1', text: 'Works?' }] },
    { id: 'c-door', name: 'Door', libraryEntryId: 'lib-door', checklist: [] },
  ] }],
};
const nodeTypes = [{ id: 'nt-cam', name: 'Camera' }, { id: 'nt-door', name: 'Door' }];
const node = (id, type) => ({ id, page_index: 0, x_pct: 0.5, y_pct: 0.5, node_type_id: type, title: id.toUpperCase(), suite_device_id: id });
const first = [node('a', 'nt-cam'), node('b', 'nt-cam'), node('c', 'nt-cam'), node('d', 'nt-door'), node('e', 'nt-door')];
const send = (nodes, existingMarkers = {}, types = nodeTypes) => {
  let n = 0;
  return buildWalkMarkers({
    nodes, nodeTypes: types, template, moduleId: 'm1', categoryFor: { 'nt-cam': 'c-cam', 'nt-door': 'c-door' },
    pageSize: () => ({ width: 1000, height: 500, rotation: 0 }), existingMarkers, newId: () => `mk-${Object.keys(existingMarkers).length + (n += 1)}`,
    renames: categoryRenames({ nodeTypes: types, floors: [{ nodes }] }, Object.values(existingMarkers)),
  });
};
const of = (markers, id) => Object.values(markers).find((marker) => marker.suiteId === id);
const change = (nodes, id, type) => nodes.map((one) => (one.id === id ? { ...one, node_type_id: type } : one));

test('a device with no answers follows its new Category; one with answers keeps its own and is named each time', () => {
  const { markers } = send(first);
  of(markers, 'a').checklistResponses = { q1: { selection: 'Y' } };
  const nodes = change(change(first, 'a', 'nt-door'), 'b', 'nt-door');
  let again = send(nodes, markers);
  for (const pass of [1, 2]) {
    assert.equal(of(again.markers, 'b').categoryId, 'c-door', `send ${pass}`);
    assert.equal(of(again.markers, 'a').categoryId, 'c-cam');
    assert.equal(of(again.markers, 'a').checklistResponses.q1.selection, 'Y');
    assert.deepEqual(again.otherCategory, [{ name: 'A', category: 'Door' }]);
    again = send(nodes, again.markers);
  }
});

test('a Category picked in Survey stays, and is not named while the walk says the same as before', () => {
  const { markers } = send(first);
  Object.assign(of(markers, 'c'), { categoryId: 'c-door' });
  const again = send(first, markers);
  assert.equal(of(again.markers, 'c').categoryId, 'c-door');
  assert.deepEqual(again.otherCategory, []);
});

test('a new name for a Category changes nothing and names nothing', () => {
  const { markers } = send(first);
  const again = send(first, markers, [nodeTypes[0], { id: 'nt-door', name: 'Opening' }]);
  assert.deepEqual(again.otherCategory, []);
  assert.equal(of(again.markers, 'd').categoryId, 'c-door');
});

test('without the names of the last send, nothing is told apart', () => {
  assert.equal(categoryRenames({ nodeTypes, floors: [{ nodes: first }] }, [{ suiteId: 'a' }]).size, 0);
});

test('moving a marker to another Category drops the old one\'s library link', () => {
  const { markers } = send(first);
  const marker = of(markers, 'a');
  assert.equal(marker.libraryEntryId, 'lib-cam');
  const { changes } = planSurveyMarkerTransfer({ mode: 'move', markers, ids: [marker.id], moduleId: 'm1', categoryId: 'c-door' });
  assert.equal(changes[0].after.libraryEntryId, null);
});

test('the Category a send gave outlives a save', () => {
  const marker = of(send(first).markers, 'a');
  assert.equal(marker.suiteWalkBaseline.category, 'c-cam');
  assert.equal(suiteFieldsFromRowData(JSON.parse(JSON.stringify(marker))).suiteWalkBaseline.category, 'c-cam');
});

const libraryOf = (marker) => {
  const category = template.modules[0].categories.find((one) => one.id === marker.categoryId);
  return category ? { categoryName: category.name, categoryEntryId: category.libraryEntryId } : null;
};

test('the job sent back to Plot says the Category the crew picked, and what it was', () => {
  const page = { width: 1000, height: 500, rotation: 0 };
  const item = (suiteId, categoryName) => ({ suiteId, tag: suiteId.toUpperCase(), library: { categoryName }, pageId: 'B01', position: { x: 0.5, y: 0.5 }, mediaIds: [], source: { app: 'plot', nativeId: `plot-${suiteId}` } });
  const manifest = { format: 'kalvoe.job', version: 1, sourceApp: 'plot', job: { suiteJobId: 'job-1', name: 'Job', source: { app: 'plot', nativeId: 'job-1' } }, pages: [{ pageId: 'B01', file: 'pages/B01.pdf', pageIndex: 0, widthPt: 1000, heightPt: 500, source: { app: 'plot', nativeId: 'sheet-1' } }], items: [item('a', 'CCTV'), item('b', 'CCTV'), item('d', 'Doors')], annotations: [], media: [] };
  const marker = (id, categoryId, category, name) => ({
    id: `mk-${id}`, suiteId: id, name: id.toUpperCase(), moduleId: 'm1', categoryId, pageNumber: 1, bounds: { x: 495, y: 245, width: 10, height: 10 }, suiteCategory: { name },
    suiteOrigin: { pageId: 'B01', x: 0.5, y: 0.5, tag: id.toUpperCase(), center: { x: 500, y: 250 }, page }, suiteWalkBaseline: { name: id.toUpperCase(), from: `plot-${id}`, category },
  });
  const markers = { a: marker('a', 'c-door', 'c-cam', 'CCTV'), b: marker('b', 'c-cam', 'c-cam', 'CCTV'), d: marker('d', 'c-door', 'c-door', 'Doors') };
  const { manifest: back, counts } = buildReturnManifest({ manifest, documents: [{ documentId: 'doc', markers }], libraryOf });
  const library = (id) => back.items.find((one) => one.suiteId === id).library;
  // "Doors" is what Plot calls it, so Plot can find its own Block.
  assert.deepEqual(library('a'), { categoryEntryId: 'lib-door', categoryName: 'Door', aliases: ['Doors'], was: { categoryName: 'Camera' } });
  assert.equal(library('b')?.was, undefined);
  assert.equal(counts.unchanged, 2);
});

test('the same Category in another Template is no change', () => {
  const was = { categoryId: 'x', suiteWalkBaseline: { category: 'y' } };
  assert.equal(pickedCategory(was, () => ({ categoryName: 'Camera' })), null);
  assert.equal(pickedCategory({ ...was, suiteWalkBaseline: {} }, () => ({ categoryName: 'Camera' })), null);
  assert.equal(namesByCategory([{ markers: { a: { ...was, deleted: true } } }]).size, 0);
});
