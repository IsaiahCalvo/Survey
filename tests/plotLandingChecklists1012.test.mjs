// KAL-1012: Plot sends each device's closet, panel and port, and a checklist
// for each door type. The Template comes ready made; the marker shows the rest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { jobToWalk } from '../src/suite/jobPackage.js';
import { buildWalkMarkers, isWaitingMarker } from '../src/suite/walkthruHandoff.js';
import { templateFromJob } from '../src/suite/suiteArrival.js';
import { sharedChecklist } from '../src/suite/typicalChecklists.js';
import { connectWaiting, linksToKeep, planArrival, waitingGroups } from '../src/suite/templateRule.js';
import { suiteLandingOf } from '../src/survey/suiteMarkerFields.js';

const typicals = [
  { code: 'A7', name: 'Card Reader Door', door: true, checklist: ['Is the cable pulled?', 'Is the card reader installed?'] },
  { code: 'A2', name: 'Contact Only Door', door: true, checklist: ['Is the cable pulled?', 'Is the door contact installed?'] },
  { code: 'N1', name: 'Dome', checklist: ['Is the cable pulled?', 'Is the dome installed?', 'Is the camera online?'] },
  { code: 'N2', name: 'PTZ', checklist: ['Is the cable pulled?', 'Is the PTZ installed?', 'Is the camera online?'] },
];
const item = (n, categoryName, typicalCode, landing) => ({
  suiteId: `d${n}`, tag: `T-${n}`, pageId: 'p1', position: { x: 0.1 * n, y: 0.5 },
  library: { categoryName }, source: { app: 'plot', nativeId: `d${n}` }, ...(typicalCode ? { typicalCode } : {}), ...(landing ? { landing } : {}),
});
const manifest = (items, more = { typicals }) => ({
  format: 'kalvoe.job', version: 1, sourceApp: 'plot', job: { name: 'Elm School' },
  pages: [{ pageId: 'p1', file: 'pages/p1.pdf', name: 'Level 1', widthPt: 100, heightPt: 100 }], items, annotations: [], media: [], ...more,
});
const door = { closet: 'MDF (Room 101)', panel: 'ACP-1-01', port: 'Door 1' };
const items = [
  item(1, 'Card reader', 'A7', door), item(2, 'Card reader', 'A2'), item(3, 'Card reader'),
  item(4, 'Camera', 'N1', { closet: 'MDF (Room 101)', panel: 'SW-MDF', port: 'Port 1' }), item(5, 'Camera', 'N2'),
];
const ids = () => { let n = 0; return (kind = 'm') => `${kind}${n += 1}`; };
const place = (walk, template, plan, more = {}) => buildWalkMarkers({
  nodes: walk.floors[0].nodes, nodeTypes: walk.nodeTypes, template, moduleId: plan?.template?.modules[0].id ?? null, categoryFor: plan?.categoryFor || {}, newId: ids(), keepWaiting: true, ...more,
}).markers;

test('"Make a Template from this job": a Category for each door type, with its checklist', () => {
  const walk = jobToWalk(manifest(items));
  const [mod] = templateFromJob(walk, [], ids()).modules;
  assert.deepEqual(mod.categories.map((category) => [category.name, category.checklist.map(({ text }) => text)]), [
    ['A7 Card Reader Door', ['Is the cable pulled?', 'Is the card reader installed?']],
    ['A2 Contact Only Door', ['Is the cable pulled?', 'Is the door contact installed?']],
    ['Card reader', ['Is the device installed?']],
    ['Camera', ['Is the cable pulled?', 'Is the device installed?', 'Is the camera online?']],
  ]);
  const itemIds = mod.categories.flatMap(({ checklist }) => checklist.map(({ id }) => id));
  assert.equal(new Set(itemIds).size, itemIds.length);
});

test('each door goes to its own Category, and shows where its cable ends', () => {
  const walk = jobToWalk(manifest(items));
  const template = templateFromJob(walk, [], ids());
  const plan = planArrival({ walk, templates: [template] });
  assert.deepEqual(plan.waiting, []);
  const markers = Object.values(place(walk, template, plan));
  const categoryOf = (marker) => template.modules[0].categories.find(({ id }) => id === marker.categoryId).name;
  assert.deepEqual(markers.map(categoryOf), ['A7 Card Reader Door', 'A2 Contact Only Door', 'Card reader', 'Camera', 'Camera']);
  assert.deepEqual(suiteLandingOf(markers[0]), door);
  assert.equal(suiteLandingOf(markers[1]), null);
});

test('a Template with one Category for every door still takes them all', () => {
  const walk = jobToWalk(manifest(items));
  const template = { id: 't', name: 'By hand', modules: [{ id: 'm', categories: [{ id: 'cr', name: 'Card readers' }, { id: 'cam', name: 'Camera' }] }] };
  const plan = planArrival({ walk, templates: [template] });
  assert.deepEqual(plan.waiting, []);
  assert.equal(Object.values(plan.categoryFor).filter(({ categoryId }) => categoryId === 'cr').length, 3);
});

test('a new door type waits under its own name; the other doors here do not answer for it', () => {
  const first = jobToWalk(manifest([items[0]]));
  const template = templateFromJob(first, [], ids());
  const here = Object.values(place(first, template, planArrival({ walk: first, templates: [template] })));
  const next = jobToWalk(manifest(items.slice(0, 2)));
  const plan = planArrival({ walk: next, templates: [template], markers: here });
  assert.deepEqual(plan.waiting.map((type) => type.doorType), ['Contact Only Door']);
  const markers = place(next, template, plan);
  const [group, ...others] = waitingGroups(markers);
  assert.deepEqual([group.name, group.markers.length, others.length], ['A2 Contact Only Door', 1, 0]);
  // A Category added later under that name takes it.
  const later = { ...template, modules: [{ ...template.modules[0], categories: [...template.modules[0].categories, { id: 'new', name: 'Contact only door' }] }] };
  const connected = Object.values(connectWaiting(markers, later));
  assert.deepEqual(connected.map(({ categoryId }) => categoryId), ['new']);
  assert.equal(isWaitingMarker(connected[0]), false);
});

test('the next job numbers a door type differently: its name still finds the Category', () => {
  const template = templateFromJob(jobToWalk(manifest(items.slice(0, 2))), [], ids());
  const next = jobToWalk(manifest([items[0]], { typicals: [{ ...typicals[0], code: 'A7' }] }));
  const other = jobToWalk(manifest([{ ...items[0], typicalCode: 'A40' }], { typicals: [{ ...typicals[0], code: 'A40' }] }));
  for (const walk of [next, other]) {
    const plan = planArrival({ walk, templates: [template] });
    assert.deepEqual(Object.values(plan.categoryFor).map(({ categoryId }) => categoryId), [template.modules[0].categories[0].id]);
  }
});

test('a pick for one door type is kept for that type only', () => {
  const walk = jobToWalk(manifest([{ ...items[1], library: { categoryName: 'Card reader', aliases: ['Door'] } }]));
  const [type] = walk.nodeTypes;
  const kept = linksToKeep([{ nodeTypeId: type.id, nodeTypeName: 'A2 Contact Only Door', categoryId: 'c', moduleId: 'm' }], walk);
  assert.deepEqual(kept.map(({ name }) => name), ['Contact Only Door']);
});

test('a resend moves the landing, clears one Plot took away, and keeps the answers', () => {
  const walk = jobToWalk(manifest([items[0]]));
  const template = templateFromJob(walk, [], ids());
  const plan = planArrival({ walk, templates: [template] });
  const [[key, marker]] = Object.entries(place(walk, template, plan));
  const existing = { [key]: { ...marker, checklistResponses: { i1: { selection: 'Y' } } } };
  const send = (landing, more) => place(jobToWalk(manifest([item(1, 'Card reader', 'A7', landing)], more)), template, plan, { existingMarkers: existing })[key];
  const moved = send({ closet: 'IDF 1', panel: 'ACP-2-01', port: 'Door 3' });
  assert.deepEqual(suiteLandingOf(moved), { closet: 'IDF 1', panel: 'ACP-2-01', port: 'Door 3' });
  assert.deepEqual(moved.checklistResponses, { i1: { selection: 'Y' } });
  assert.equal(suiteLandingOf(send(undefined)), null);
  // An older Plot says nothing about landings: what is here stays.
  assert.deepEqual(suiteLandingOf(send(undefined, {})), door);
});

test('a job file from an older Plot reads as before', () => {
  const walk = jobToWalk(manifest(items.map(({ typicalCode: _code, landing: _landing, ...rest }) => rest), {}));
  assert.deepEqual(walk.nodeTypes.map(({ name, doorType, checklists }) => [name, doorType, checklists]), [['Card reader', undefined, undefined], ['Camera', undefined, undefined]]);
  assert.equal('landing' in walk.floors[0].nodes[0], false);
});

test('gear that does another job than the rest of its Category gets its own (KAL-1015)', () => {
  const paging = [
    { code: 'V1', name: 'Amplifier', checklist: ['Is the cable pulled?', 'Is the amplifier installed?', 'Does it work?'] },
    { code: 'V2', name: 'Ceiling Speaker', checklist: ['Is the cable pulled?', 'Is the speaker installed?', 'Does it play a page?'] },
    { code: 'V3', name: 'Horn', checklist: ['Is the cable pulled?', 'Is the horn installed?', 'Does it play a page?'] },
  ];
  const walk = jobToWalk(manifest(['V1', 'V2', 'V2', 'V3'].map((code, n) => item(n + 1, 'Paging', code)), { typicals: paging }));
  const template = templateFromJob(walk, [], ids());
  assert.deepEqual(template.modules[0].categories.map((category) => [category.name, category.checklist.map(({ text }) => text)]), [
    ['V1 Amplifier', paging[0].checklist],
    ['Paging', ['Is the cable pulled?', 'Is the device installed?', 'Does it play a page?']],
  ]);
  const plan = planArrival({ walk, templates: [template] });
  assert.deepEqual(plan.waiting, []);
  assert.equal(new Set(Object.values(plan.categoryFor).map(({ categoryId }) => categoryId)).size, 2);
  // A Template with one "Paging" Category still takes them all.
  assert.deepEqual(planArrival({ walk, templates: [{ id: 't', name: 'By hand', modules: [{ id: 'm', categories: [{ id: 'p', name: 'Paging' }] }] }] }).waiting, []);
});

test('sharedChecklist: one list stays whole; equal lists stay whole', () => {
  const a = { code: 'a', items: ['One?', 'Two?'] };
  assert.deepEqual(sharedChecklist([a, { code: null, items: [] }]), ['One?', 'Two?']);
  assert.deepEqual(sharedChecklist([a, { ...a, code: 'b' }]), ['One?', 'Two?']);
  assert.deepEqual(sharedChecklist([]), []);
  assert.deepEqual(sharedChecklist(undefined), []);
});
