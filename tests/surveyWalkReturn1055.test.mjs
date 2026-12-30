// A drawing that went from Survey to Walkthru and comes back: its own photos and marks are here once (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { walkPhotos } from '../src/suite/handoffPhotos.js';
import { jobToWalk } from '../src/suite/jobPackage.js';
import { importReturnedMarkups } from '../src/suite/jobMarkupImport.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { broughtMediaId, stableId } from '../src/suite/walkthruHandoff.js';

const WALK = '11111111-1111-4111-8111-111111111111';
const PAGE = { width: 612, height: 792, rotation: 0 };
const red = { id: 'red-1', type: 'rect', left: 10, top: 10, width: 50, height: 50, stroke: '#ff0000', data: { id: 'red-1', type: 'rect' } };

function drawing(objects) {
  let byPage = { 1: { objects } }; const meta = {}; let made = 0;
  const handle = { getByPage: () => byPage, applyByPage: (next) => { byPage = { ...byPage, ...next }; }, getMeta: (key) => meta[key] || null, setMeta: (key, value) => { meta[key] = value; } };
  const bring = (...ids) => importReturnedMarkups({
    handle, pageSize: () => PAGE, jobId: WALK, newId: () => `new-${made += 1}`,
    floor: { markups: ids.map((id) => ({ pageNumber: 1, mark: { id, pageId: 'f1', shape: 'rectangle', color: '#00ff00', style: { width: 2 }, points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.2 }] } })) },
  });
  return { bring, handle, meta, objects: () => byPage[1].objects };
}

test('Walkthru and Survey name a mark the same way', async () => {
  // Walkthru's brought-media.test.ts holds the same id.
  assert.equal(await stableId('kalvoe-mark', WALK, 'red-1'), '27682f8e-e663-8e6f-bd78-46db3a96ea3e');
});

test('a mark drawn here comes back once and stays as it is here; one the walker drew comes in', async () => {
  const { bring, objects } = drawing([red]);
  const back = await stableId('kalvoe-mark', WALK, 'red-1');
  assert.equal((await bring(back, 'walker-1')).marks, 1);
  assert.deepEqual(objects().map(({ id, stroke }) => [id, stroke]), [['red-1', '#ff0000'], ['new-1', 'rgba(0, 255, 0, 1)']]);
  assert.equal((await bring(back, 'walker-1')).marks, 0);
  assert.equal(objects().length, 2);
});

test('a mark sent from here and deleted since stays out', async () => {
  const { bring, meta, objects } = drawing([]);
  meta[JOB_MARKUPS_META] = [{ key: 'k', id: 'red-1', sourceId: 'red-1', jobId: 'project', pageNumber: 1 }];
  assert.equal((await bring(await stableId('kalvoe-mark', WALK, 'red-1'))).marks, 0);
  assert.equal(objects().length, 0);
});

test('a photo from Survey keeps the id it had here; the walk\u2019s own has its own', () => {
  assert.equal(broughtMediaId({ id: 'new', client_id: 'job:photo-1' }), 'photo-1');
  for (const client_id of [null, undefined, '8a4b', 'job:', 'job:a/b']) assert.equal(broughtMediaId({ client_id }), null);
  const asset = { kind: 'photo', node_id: 'n1', storage_path: 'w/a.jpg' };
  const walk = { floors: [{ nodes: [{ id: 'n1', suite_device_id: 'cam', node_type_id: 'c' }] }], mediaAssets: [{ ...asset, id: 'a', client_id: 'job:photo-1' }, { ...asset, id: 'b', storage_path: 'w/b.jpg' }, { ...asset, id: 'c', client_id: 'job:photo-1', storage_path: 'w/c.jpg' }] };
  assert.deepEqual(walkPhotos(walk).map(({ key }) => key), ['photo-1', 'b', 'c']);
});

test('a mark drawn here is known when the walk went on to Plot and Plot\u2019s job comes first', async () => {
  const through = async (objects, meta = {}) => {
    const page = drawing(objects);
    Object.assign(page.meta, meta);
    const mark = { id: `field-mark-${await stableId('kalvoe-mark', WALK, 'red-1')}`, pageId: 'B02', shape: 'rectangle', color: '#ff0000', points: [{ x: 0.4, y: 0.4 }, { x: 0.6, y: 0.6 }] };
    const bring = () => importReturnedMarkups({ handle: page.handle, pageSize: () => PAGE, jobId: 'plot-job', walkIds: [WALK], newId: () => 'second', floor: { markups: [{ pageNumber: 1, mark }] } });
    return [(await bring()).marks, (await bring()).marks, page.objects().map(({ id }) => id)];
  };
  assert.deepEqual(await through([red]), [0, 0, ['red-1']]);
  assert.deepEqual(await through([], { [JOB_MARKUPS_META]: [{ key: 'k', id: 'red-1', sourceId: 'red-1', jobId: 'project', pageNumber: 1 }] }), [0, 0, []], 'deleted here since: it stays out');
});

test('a Plot job names the walks it was made from', () => {
  const job = (more) => jobToWalk({ sourceApp: 'plot', job: { suiteJobId: 'plot-job', name: 'Office', ...more }, pages: [], items: [] }).walk;
  assert.deepEqual(job({ walkIds: [WALK, '', 7] }).walkIds, [WALK]);
  for (const walkIds of [undefined, [], 'x']) assert.equal('walkIds' in job({ walkIds }), false);
});
