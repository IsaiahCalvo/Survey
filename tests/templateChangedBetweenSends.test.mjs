// KAL-1055: the Template changes in Survey between two sends. Marks of a Category moved to another Module were seen
// in no Module, and Plot showed the id of a deleted checklist step in place of its words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { connectWaiting, inMovedModule, planArrival } from '../src/suite/templateRule.js';
import { buildWalkMarkers } from '../src/suite/walkthruHandoff.js';
import { templateVersions } from '../src/suite/goneCategories.js';
import { checklistLabelsFrom, checklistWords, fieldEvidence } from '../src/suite/jobReturn.js';

const steps = [{ id: 's1', text: 'Mounted level?' }, { id: 's2', text: 'Aimed' }];
const template = (first, second, more = []) => ({ id: 't1', modules: [{ id: 'm1', categories: first }, { id: 'm2', categories: second }, ...more] });
const cam = (checklist = steps) => ({ id: 'c-cam', name: 'Camera', checklist });
const door = { id: 'c-door', name: 'Door' };

test('a mark goes to the Module its Category was moved to', () => {
  const markers = {
    a: { categoryId: 'c-cam', moduleId: 'm1', spaceId: 'm1', name: 'C-1', checklistResponses: { s1: { selection: 'Y' } } },
    b: { categoryId: 'c-door', moduleId: 'm1' },
    gone: { categoryId: 'c-old', moduleId: 'm1' },
    deleted: { categoryId: 'c-cam', moduleId: 'm1', deleted: true },
    waits: { categoryId: 'suite:name:Camera', moduleId: 'suite-waiting' },
  };
  assert.deepEqual(inMovedModule(markers, template([door], [cam()])), { a: { ...markers.a, moduleId: 'm2', spaceId: 'm2' } });
  assert.deepEqual(inMovedModule(markers, template([door, cam()], [])), {});
  assert.deepEqual(inMovedModule(markers, null), {});
});

test('a Category in two other Modules is not guessed at', () => {
  assert.deepEqual(inMovedModule({ a: { categoryId: 'c-cam', moduleId: 'm1' } }, template([], [cam()], [{ id: 'm3', categories: [cam()] }])), {});
});

const marker = { categoryId: 'c-cam', moduleId: 'm1', checklistResponses: { s1: { selection: 'Y' }, s2: { selection: 'N' } } };
const said = (latest, versions, one = marker) => fieldEvidence(one, checklistWords(checklistLabelsFrom([latest]), versions)).checklist;

test('a deleted step is told in words, never by its id', () => {
  assert.equal(said(template([cam([steps[0]])], [])), 'Mounted level? Y; A step no longer in the Template: N');
  assert.equal(said(template([], []), [], { ...marker, categoryId: 'suite:name:Camera', moduleId: 'suite-waiting' }), 'A step no longer in the Template: Y; A step no longer in the Template: N');
});

test('a drawing that keeps its version of the Template says the words the crew saw', () => {
  const now = template([], [cam([{ id: 's1', text: 'Level and tight?' }])]);
  assert.equal(said(now, [template([cam()], [])]), 'Mounted level? Y; Aimed: N');
  assert.equal(said(now), 'Level and tight? Y; A step no longer in the Template: N');
});

test('the versions a document keeps are read from it', () => {
  const kept = { 'surveyTemplateBinding:t1': { used: true, snapshot: { id: 't1' } }, 'surveyTemplateBinding:t2': { used: false, snapshot: { id: 't2' } } };
  assert.deepEqual(templateVersions({ getMeta: (key) => kept[key] ?? null }, [{ id: 't1' }, { id: 't2' }, { id: 't3' }]), [{ id: 't1' }]);
});

const DOOR = 'Contact Only Door';
const doorType = { id: 't', name: 'Doors', doorType: DOOR, doorCode: 'A6' };
const nodeOf = (id, more = {}) => ({ id, suite_device_id: id, title: id, node_type_id: 't', page_index: 0, x_pct: 10, y_pct: 10, floor_id: 'f', ...more });
const left = (id, more = {}) => ({
  id, suiteId: id, name: id, categoryId: `suite:name:A6 ${DOOR}`, moduleId: 'suite-transfer', suiteCategory: { name: 'Doors', doorType: DOOR, doorCode: 'A6' },
  suiteLeft: { categoryId: 'c-a6', moduleId: 'm1' }, suiteWalkBaseline: { category: 'c-a6' }, ...more,
});
const answered = { checklistResponses: { s1: { selection: 'Y' } } };
const doorsOnly = { id: 't1', modules: [{ id: 'm1', categories: [{ id: 'c-doors', name: 'Doors', checklist: [{ id: 'd1', text: 'Closes' }] }] }] };
const withOwn = { id: 't1', modules: [{ id: 'm1', categories: [...doorsOnly.modules[0].categories, { id: 'c-a6', name: `A6 ${DOOR}`, checklist: steps }] }] };

test('a door whose own Category is gone goes with all doors only when it has no answers to lose', () => {
  const markers = { a: left('a', answered), b: left('b') };
  const now = { ...markers, ...connectWaiting(markers, doorsOnly) };
  assert.deepEqual([now.a.categoryId, now.b.categoryId], [`suite:name:A6 ${DOOR}`, 'c-doors']);
  assert.equal('broad' in now.b, false);
  assert.equal(connectWaiting({ a: now.a }, withOwn).a.categoryId, 'c-a6', 'its own Category is back');
});

test('and the next sends leave it waiting too, also once the others are with all doors', () => {
  const walk = { nodeTypes: [doorType], floors: [{ id: 'f', nodes: [nodeOf('a'), nodeOf('b'), nodeOf('new')] }] };
  let markers = { a: left('a', answered), b: left('b') };
  for (let go = 0; go < 2; go += 1) {
    const plan = planArrival({ walk, templates: [doorsOnly], markers: Object.values(markers), projectTemplateIds: ['t1'] });
    const built = buildWalkMarkers({
      nodes: walk.floors[0].nodes, nodeTypes: walk.nodeTypes, template: doorsOnly, categoryFor: plan.categoryFor, existingMarkers: markers,
      pageSize: () => ({ width: 612, height: 792 }), newId: () => 'n', keepWaiting: true,
    });
    markers = built.markers;
    const at = Object.fromEntries(Object.values(markers).map((one) => [one.suiteId, one.categoryId]));
    assert.deepEqual(at, { a: `suite:name:A6 ${DOOR}`, b: 'c-doors', new: 'c-doors' }, `send ${go + 1}`);
    assert.deepEqual(markers.a.checklistResponses, answered.checklistResponses);
  }
});

test('an answer the device already has, to a deleted step, is not counted as lost', () => {
  const existing = { a: { id: 'a', suiteId: 'a', categoryId: 'c-doors', moduleId: 'm1', suiteWalkBaseline: {}, checklistResponses: { old: { selection: 'Y' } } } };
  const send = (answers) => buildWalkMarkers({
    nodes: [nodeOf('a', { checklist_answers: answers })], nodeTypes: [doorType], template: doorsOnly, existingMarkers: existing,
    categoryFor: { t: { categoryId: 'c-doors', moduleId: 'm1' } }, pageSize: () => ({ width: 612, height: 792 }), newId: () => 'n',
  });
  const same = send([{ id: 'old', label: 'Gone step', selection: 'Y' }]);
  assert.equal(same.answersLeft ?? same.summary?.answersLeft, 0);
  const other = send([{ id: 'never', label: 'Never here', selection: 'Y' }]);
  assert.equal(other.answersLeft ?? other.summary?.answersLeft, 1);
});
