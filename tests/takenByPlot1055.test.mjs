// Plot takes what the crew changed, then the designer changes the same thing again (KAL-1055). Survey used to keep the
// crew's older word and offer it back to Plot at every return.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWalkMarkers } from '../src/suite/walkthruHandoff.js';
import { jobToWalk } from '../src/suite/jobPackage.js';

const template = { id: 't1', modules: [{ id: 'm1', categories: [{ id: 'c-cam', name: 'Camera', checklist: [] }] }] };
const node = (over = {}) => ({
  id: 'native-1', suite_device_id: 'dev-1', node_type_id: 'nt', page_index: 0, x_pct: 0.25, y_pct: 0.5,
  title: 'C-1', location: 'Lobby', notes: 'Walk note.', origin_page_id: 'B01', ...over,
});
const send = (over, marker) => buildWalkMarkers({
  nodes: [node(over)], nodeTypes: [{ id: 'nt', name: 'Camera' }], template, moduleId: 'm1', categoryFor: { nt: 'c-cam' },
  pageSize: () => ({ width: 1224, height: 792, rotation: 0 }), existingMarkers: marker ? { m: marker } : {}, newId: () => 'm',
}).markers.m;
const at = (when, words) => Object.fromEntries(Object.entries(words).map(([key, said]) => [key, { ...(key === 'spot' ? said : { said }), at: when }]));
const middle = (marker) => marker.bounds.x + marker.bounds.width / 2;
const crew = (marker) => ({ ...marker, name: 'CREW', location: 'Crew room', note: { text: 'Crew note' }, bounds: { ...marker.bounds, x: marker.bounds.x + 122.4 } });
const took = at('one', { tag: 'CREW', location: 'Crew room', notes: 'Crew note', spot: { x: 0.35, y: 0.5 } });

test("Plot's newer words and spot replace the ones it took from here", () => {
  const marker = send({ title: 'PLOT', location: null, notes: 'Plot note', x_pct: 0.6, taken: took }, crew(send()));
  assert.deepEqual([marker.name, marker.location, marker.note.text], ['PLOT', null, 'Plot note']);
  assert.ok(Math.abs(middle(marker) - 0.6 * 1224) < 0.01);
  assert.deepEqual([marker.suiteWalkBaseline.name, marker.suiteWalkBaseline.note], ['PLOT', 'Plot note']);
});

test('a note Plot took and then cleared goes', () => {
  assert.equal(send({ notes: undefined, taken: took }, crew(send())).note.text, undefined);
});

test('a word the crew gave after that stays', () => {
  const later = { ...crew(send()), name: 'CREW 2', location: 'Crew room 2' };
  later.bounds = { ...later.bounds, x: later.bounds.x + 50 };
  const marker = send({ title: 'PLOT', location: 'Plot room', x_pct: 0.6, taken: took }, later);
  assert.deepEqual([marker.name, marker.location, marker.bounds], ['CREW 2', 'Crew room 2', later.bounds]);
});

test('the same word given here again is a new change', () => {
  const followed = send({ title: 'PLOT', location: 'Plot room', x_pct: 0.6, taken: took }, crew(send()));
  const back = { ...followed, name: 'CREW', location: 'Crew room' };
  const again = send({ title: 'PLOT 2', location: 'Plot room 2', x_pct: 0.6, taken: took }, back);
  assert.deepEqual([again.name, again.location], ['CREW', 'Crew room']);
  // Plot takes it once more.
  const more = send({ title: 'PLOT 3', location: 'Plot room 3', x_pct: 0.6, taken: { ...took, ...at('two', { tag: 'CREW', location: 'Crew room' }) } }, again);
  assert.deepEqual([more.name, more.location], ['PLOT 3', 'Plot room 3']);
});

test('without word of what Plot took, a change made here stays as before', () => {
  const marker = send({ title: 'PLOT', location: 'Plot room', x_pct: 0.6 }, crew(send()));
  assert.deepEqual([marker.name, marker.location], ['CREW', 'Crew room']);
});

test('a device moved here that Plot has there too follows its next move', () => {
  const settled = send({ x_pct: 0.35 }, crew(send()));
  assert.ok(Math.abs(middle(settled) - 0.35 * 1224) < 0.01);
  assert.ok(Math.abs(middle(send({ x_pct: 0.7 }, settled)) - 0.7 * 1224) < 0.01);
});

test('a device the crew found follows Plot once Plot has it', () => {
  const found = { id: 'm', suiteId: 'dev-1', name: 'FOUND', location: 'Hall', categoryId: 'c-cam', moduleId: 'm1', pageNumber: 1, bounds: { x: 300, y: 300, width: 20, height: 20 }, checklistResponses: {} };
  const marker = send({ title: 'PLOT', location: 'Office', x_pct: 0.6, taken: at('one', { tag: 'FOUND', location: 'Hall', spot: { x: 310 / 1224, y: 310 / 792 } }) }, found);
  assert.deepEqual([marker.name, marker.location], ['PLOT', 'Office']);
  assert.ok(Math.abs(middle(marker) - 0.6 * 1224) < 0.01);
});

test('the job file carries what Plot took', () => {
  const walk = jobToWalk({
    format: 'kalvoe.job', version: 1, sourceApp: 'plot', job: { suiteJobId: 'j', name: 'Job', source: { app: 'plot', nativeId: 'j' } }, annotations: [],
    pages: [{ pageId: 'B01', file: 'pages/B01.pdf', pageIndex: 0, title: 'B01', widthPt: 612, heightPt: 792, source: { app: 'plot', nativeId: 's' } }],
    items: [{ suiteId: 'dev-1', tag: 'C-1', library: { categoryName: 'Camera' }, pageId: 'B01', position: { x: 0.1, y: 0.1 }, taken: took, mediaIds: [], source: { app: 'plot', nativeId: 'd' } }],
  }, []);
  assert.deepEqual(walk.floors[0].nodes[0].taken, took);
});
