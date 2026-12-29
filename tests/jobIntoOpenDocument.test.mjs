import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as Y from 'yjs';
import { openAnnotationDoc } from '../src/services/annotationDocSync.js';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { pageScaleFromObjects } from '../src/utils/measure/measureScale.js';

const eighth = { ptPerUnit: 9, unit: 'ft', label: '1/8" = 1\'' };
const quarter = { ptPerUnit: 18, unit: 'ft', label: '1/4" = 1\'' };
const page = { width: 612, height: 792, rotation: 0 };
const line = (id, scale) => ({
  id, type: 'line', left: 10, top: 10, width: 100, height: 0, x1: 0, y1: 0, x2: 100, y2: 0,
  stroke: '#ff0000', strokeWidth: 1, data: { id, measure: { kind: 'length', scale } },
});
const sent = (id, scale) => ({
  pageNumber: 1,
  mark: {
    id, pageId: 'p', shape: 'line', color: '#ff0000', style: { width: 2, tool: 'line' },
    points: [{ x: 0.1, y: 0.4 }, { x: 0.4, y: 0.4 }], measure: { kind: 'length', scale },
  },
});
let made = 0;
const bringIn = (handle, markups) => importJobMarkups({
  handle, floor: { markups }, pageSize: () => page, jobId: 'job', newId: () => `new-${made += 1}`,
});
const open = (doc, enableRealtime) => openAnnotationDoc({
  actorUserId: 'me', documentId: 'open-in-a-tab', supabase: null, clientId: 'here', enableLocal: false, enableRealtime, doc,
});
const soon = () => new Promise((resolve) => { setImmediate(resolve); });

test('a job added from Home shows on a document that is open in a tab', async () => {
  const doc = new Y.Doc();
  const tab = await open(doc, true);
  const shown = [];
  tab.onChange((byPage) => shown.push(byPage));
  tab.applyByPage({ 1: { objects: [line('mine', eighth)] } });
  await soon();
  assert.equal(shown.length, 0, 'the tab is not told of its own marks');

  const fromHome = await open(doc, false);
  assert.equal(bringIn(fromHome, [sent('theirs', eighth)]).marks, 1);
  await soon();
  assert.equal(shown.length, 1, 'told once, for the marks and the notes of the job together');
  assert.equal(shown[0][1].objects.length, 2);

  // The tab's next save keeps them.
  tab.applyByPage({ ...tab.getByPage() });
  assert.equal(fromHome.getByPage()[1].objects.length, 2);
  await soon();
  assert.equal(shown.length, 1);
  await fromHome.destroy();
  await tab.destroy();
});

test('a size measured at another scale leaves the sizes on the page as they are', async () => {
  const handle = await open(new Y.Doc(), false);
  handle.applyByPage({ 1: { objects: [line('mine', eighth)] } });
  bringIn(handle, [sent('same', eighth), sent('other', quarter)]);
  const { objects } = handle.getByPage()[1];
  assert.equal(objects.length, 3);
  assert.equal(pageScaleFromObjects(objects).ptPerUnit, 9);
  assert.deepEqual(objects.map((object) => [object.data.measure.scale.ptPerUnit, Boolean(object.data.measure.ownScale)]), [[9, false], [9, false], [18, true]]);
  await handle.destroy();
});

test('a page with no scale takes the one the job brings', async () => {
  const handle = await open(new Y.Doc(), false);
  bringIn(handle, [sent('first', quarter), sent('second', quarter)]);
  const { objects } = handle.getByPage()[1];
  assert.equal(pageScaleFromObjects(objects).ptPerUnit, 18);
  assert.ok(objects.every((object) => !object.data.measure.ownScale));
  await handle.destroy();
});
