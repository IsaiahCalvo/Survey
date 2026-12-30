// KAL-1005: which Category and Template a device from a walk or a job gets.
import assert from 'node:assert/strict';
import test from 'node:test';
import { connectWaiting, linksToKeep, loadProjectLinks, matchTypes, planArrival, saveProjectLinks, waitingGroups } from '../src/suite/templateRule.js';
import { buildWalkMarkers, isWaitingMarker, sameCategoryName } from '../src/suite/walkthruHandoff.js';
import { jobRecordings, jobToWalk } from '../src/suite/jobPackage.js';
import { arrivalDocument, arrivalWords, planFor, templateFromJob } from '../src/suite/suiteArrival.js';

const template = (id, modules, name = id) => ({
  id, name, supabaseId: `row-${id}`,
  modules: Object.entries(modules).map(([mod, categories]) => ({
    id: `${id}-${mod}`, name: mod,
    categories: categories.map((category) => (typeof category === 'string' ? { id: `${id}-${mod}-${category}`, name: category, checklist: [] } : category)),
  })),
});
const TYPES = [{ id: 'cam', name: 'Camera' }, { id: 'door', name: 'Door' }, { id: 'drop', name: 'Network drop' }];
const walk = (counts = { cam: 6, door: 3, drop: 5 }, types = TYPES) => ({
  walk: { id: 'walk-1', name: 'Maple Street School' },
  nodeTypes: types,
  floors: [{ id: 'f1', nodes: Object.entries(counts).flatMap(([type, count]) => Array.from({ length: count }, (_, i) => ({
    id: `${type}-${i + 1}`, suite_device_id: `${type}-${i + 1}`, node_type_id: type, title: `${type} ${i + 1}`, page_index: 0, x_pct: 0.5, y_pct: 0.5,
  }))) }],
});
const page = () => ({ width: 600, height: 800, rotation: 0 });
let ids = 0;
const send = (from, tpl, categoryFor, existingMarkers = {}) => buildWalkMarkers({
  nodes: from.floors[0].nodes, nodeTypes: from.nodeTypes, template: tpl, categoryFor, existingMarkers,
  keepWaiting: true, newId: () => `m${++ids}`, pageSize: page,
}).markers;

test('a Category is found by library id, then a kept link, then its name, whatever its case or plural s', () => {
  const tpl = template('t', { Install: [{ id: 'lib', name: 'CCTV', libraryEntryId: 'e1' }, 'CAMERAS', 'Doors', 'Data'] });
  assert.equal(matchTypes([{ id: 'a', name: 'camera', library_entry_id: 'e1' }], tpl).categoryFor.a.categoryId, 'lib');
  assert.equal(matchTypes([{ id: 'a', name: 'camera' }], tpl).categoryFor.a.categoryId, 't-Install-CAMERAS');
  assert.equal(matchTypes([{ id: 'a', name: 'Door' }], tpl).categoryFor.a.categoryId, 't-Install-Doors');
  const kept = { 'network drop': { categoryId: 't-Install-Data', moduleId: 't-Install' } };
  assert.deepEqual(matchTypes([{ id: 'a', name: 'Network Drop' }], tpl, { kept }), {
    categoryFor: { a: { categoryId: 't-Install-Data', moduleId: 't-Install' } }, how: { a: 'kept' }, devices: 1,
  });
  // A kept link that is gone from the Template falls through to the name.
  assert.equal(matchTypes([{ id: 'a', name: 'Doors' }], tpl, { kept: { doors: { categoryId: 'gone' } } }).how.a, 'name');
  // The device's own name comes before the one it had in Walkthru.
  assert.equal(matchTypes([{ id: 'a', name: 'Doors', aliases: ['Data'] }], tpl).categoryFor.a.categoryId, 't-Install-Doors');
  assert.equal(matchTypes([{ id: 'a', name: 'Data outlets 2', aliases: ['Camera'] }], tpl).categoryFor.a.categoryId, 't-Install-CAMERAS');
});

test('Categories split over two Modules all count, and each device goes to its own Module', () => {
  const tpl = template('t', { Video: ['Camera'], Access: ['Door', 'Network drop'] });
  const plan = planArrival({ walk: walk(), templates: [tpl] });
  assert.equal(plan.matched, 14);
  const markers = Object.values(send(walk(), tpl, plan.categoryFor));
  assert.equal(markers.filter((marker) => marker.moduleId === 't-Video').length, 6);
  assert.equal(markers.filter((marker) => marker.moduleId === 't-Access').length, 8);
});

test('the Template: this job\'s own, then one the Project uses, then the best fit; never one that holds none', () => {
  const all = template('all', { M: ['Camera', 'Door', 'Network drop'] });
  const same = template('same', { M: ['Camera', 'Door', 'Network drop'] });
  const some = template('some', { M: ['Camera'] });
  const none = template('none', { M: ['Extinguisher'] });
  assert.equal(planArrival({ walk: walk(), templates: [none, some, all, same] }).template.id, 'all');
  assert.equal(planArrival({ walk: walk(), templates: [all, some], projectTemplateIds: ['some'] }).template.id, 'some');
  assert.equal(planArrival({ walk: walk(), templates: [all, none], projectTemplateIds: ['none'] }).template.id, 'all');
  const plan = planArrival({ walk: walk(), templates: [none] });
  assert.equal(plan.template, null);
  assert.deepEqual(plan.waiting.map((type) => [type.name, type.count]), [['Camera', 6], ['Door', 3], ['Network drop', 5]]);
  // Devices of this walk already use `same`, so a better first one does not take them over.
  const markers = Object.values(send(walk(), same, planArrival({ walk: walk(), templates: [same] }).categoryFor));
  const again = planArrival({ walk: walk(), templates: [all, same], markers, projectTemplateIds: ['all', 'same'] });
  assert.equal(again.template.id, 'same');
  assert.equal(again.waiting.length, 0);
});

test('sending again never moves a device to another Template and keeps its answers', () => {
  const mine = template('mine', { M: ['Camera', 'Door', 'Network drop'] });
  const other = template('other', { M: ['Camera', 'Door', 'Network drop'] });
  const first = send(walk(), mine, planArrival({ walk: walk(), templates: [mine] }).categoryFor);
  const [key] = Object.keys(first);
  first[key].checklistResponses = { a: { selection: 'Y' }, b: { selection: 'Y' } };
  const second = send(walk(), other, planArrival({ walk: walk(), templates: [other] }).categoryFor, first);
  assert.deepEqual(Object.keys(second).sort(), Object.keys(first).sort());
  for (const id of Object.keys(first)) {
    assert.equal(second[id].categoryId, first[id].categoryId);
    assert.equal(second[id].moduleId, first[id].moduleId);
  }
  assert.deepEqual(second[key].checklistResponses, first[key].checklistResponses);
  // Hand-mapped devices keep their Category with no Template at all, too.
  assert.equal(Object.values(send(walk(), null, {}, first)).filter(isWaitingMarker).length, 0);
  // And the answers given by hand are used for a device that is new in the walk.
  const plan = planArrival({ walk: walk({ cam: 7, door: 3, drop: 5 }, [{ id: 'cam', name: 'PTZ thing' }, ...TYPES.slice(1)]), templates: [mine], markers: Object.values(first) });
  assert.deepEqual(plan.categoryFor.cam, { categoryId: 'mine-M-Camera', moduleId: 'mine-M' });
});

test('a device with no Category comes in and waits; the Template or Category added later connects it', () => {
  const cams = template('t', { M: ['Camera', 'Door'] });
  const markers = send(walk(), cams, planArrival({ walk: walk(), templates: [cams] }).categoryFor);
  assert.deepEqual(waitingGroups(markers).map((group) => [group.name, group.markers.length]), [['Network drop', 5]]);
  assert.deepEqual(connectWaiting(markers, cams), {});
  const later = template('t', { M: ['Camera', 'Door'], Data: ['Network Drops'] });
  const connected = connectWaiting(markers, later);
  assert.equal(Object.keys(connected).length, 5);
  assert.ok(Object.values(connected).every((marker) => marker.categoryId === 't-Data-Network Drops' && marker.moduleId === 't-Data' && marker.bounds));
  // Devices that came in before KAL-1005 have the name only in their id.
  const old = { a: { id: 'a', name: 'CAM-1', suiteId: 's', categoryId: 'suite:name:Camera', moduleId: 'suite-transfer', note: { text: 'n' } } };
  assert.deepEqual(connectWaiting(old, cams).a, {
    ...old.a, categoryId: 't-M-Camera', moduleId: 't-M', libraryEntryId: null, suiteCategory: { name: 'Camera' },
  });
});

test('Plot\'s aliases: an added device takes the one its Category shares', () => {
  const item = (suiteId, categoryName, aliases) => ({ suiteId, tag: suiteId, pageId: 'B1', position: { x: 0.5, y: 0.5 }, library: { categoryName, ...(aliases ? { aliases } : {}) } });
  const job = (items) => jobToWalk({ sourceApp: 'plot', job: { suiteJobId: 'j' }, pages: [{ pageId: 'B1', file: 'pages/B1.pdf' }], items });
  const one = job([item('a', 'Data outlets', ['Network drop']), item('b', 'Data outlets')]);
  assert.deepEqual(one.nodeTypes.map(({ name, aliases }) => ({ name, aliases })), [{ name: 'Data outlets', aliases: ['Network drop'] }]);
  const tpl = template('t', { M: ['Network drop', 'Door'] });
  assert.equal(planArrival({ walk: one, templates: [tpl] }).matched, 2);
  const two = job([item('a', 'Devices', ['Network drop']), item('b', 'Devices', ['Door']), item('c', 'Devices')]);
  const plan = planArrival({ walk: two, templates: [tpl] });
  assert.equal(plan.matched, 2);
  assert.deepEqual(plan.waiting.map((type) => [type.name, type.count]), [['Devices', 1]]);
});

test('a job file\'s voice notes are found with their device', () => {
  assert.deepEqual(jobRecordings({
    items: [{ suiteId: 'cam', mediaIds: ['v1'] }],
    media: [
      { mediaId: 'v1', kind: 'audio', file: 'media/v1.m4a', source: { app: 'walkthru', nativeId: 'n1' } },
      { mediaId: 'v2', kind: 'audio', file: 'media/v2.m4a' },
      { mediaId: 'v3', kind: 'photo', file: 'media/v3.jpg', suiteId: 'cam' },
    ],
  }), [{ key: 'v1', file: 'media/v1.m4a', suiteId: 'cam', walkthruId: 'n1' }]);
});

test('links kept for a Project are used on its next import only', () => {
  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  saveProjectLinks('p1', [{ name: 'Network drop', categoryId: 'c', moduleId: 'm' }], storage);
  assert.deepEqual(loadProjectLinks('p1', storage), { 'network drop': { categoryId: 'c', moduleId: 'm' } });
  assert.deepEqual(loadProjectLinks('p2', storage), {});
});

test('the Template linked to the Project\'s files is the one it uses', () => {
  const all = template('all', { M: ['Camera', 'Door', 'Network drop'] });
  const mine = template('mine', { M: ['Camera'] });
  const here = { files: [{ id: 'd', markers: {} }], linkedTemplates: new Map([['row-mine', 'd']]) };
  assert.equal(planFor({ walk: walk(), templates: [all, mine], here, projectId: null }).template.id, 'mine');
});

test('"Make a Template from this job": its name, one Module, one Category a name', () => {
  let n = 0;
  const made = templateFromJob(walk(undefined, [...TYPES, { id: 'unused', name: 'Paging' }]), [{ name: 'maple street school' }], (kind) => `${kind}${++n}`);
  assert.equal(made.name, 'Maple Street School (2)');
  assert.deepEqual(made.modules.map((mod) => mod.categories.map((category) => category.name)), [['Camera', 'Door', 'Network drop']]);
  assert.equal(made.entities.length, 5);
  assert.equal(planArrival({ walk: walk(), templates: [made] }).waiting.length, 0);
});

test('what an import says', () => {
  const security = { template: { name: 'Security' } };
  const words = (result, options = security) => arrivalWords({ documents: [{}], ...result }, options).text;
  assert.equal(words({ added: 14 }), '14 devices added with the Security template.');
  assert.equal(words({ updated: 13, gone: ['Camera 4'] }), '13 devices updated with the Security template. 1 device is no longer in the walk: Camera 4.');
  assert.equal(words({ added: 14, waiting: 5 }), '14 devices added with the Security template. 5 devices wait for a Category.');
  assert.equal(words({ added: 14, waiting: 14 }, {}), '14 devices added. 14 devices wait for a Category.');
  assert.equal(words({ added: 1, templateNotLinked: true }, { template: { name: 'Security', sharedFrom: { ownerName: 'Lead' } } }),
    '1 device added with the Security template. Other people here can’t open these devices until Lead opens this drawing.');
  assert.equal(arrivalWords({ added: 14, documents: [] }, security).tone, 'success');
  // The drawing opens in Survey mode, which hides the drawn marks.
  assert.equal(words({ added: 3, marks: 1 }), '3 devices added with the Security template. 1 annotation added. Exit Survey mode to see the annotation.');
  assert.equal(words({ added: 3, marks: 2, scales: 1 }), '3 devices added with the Security template. 2 annotations and 1 page scale added. Exit Survey mode to see the annotations.');
  assert.match(words({ updated: 3, unchanged: 3, marks: 1, alreadyHere: ['A101.pdf'] }), /^1 annotation added\. Exit Survey mode to see the annotation\./);
  assert.equal(words({ marks: 2 }, {}), '1 drawing and 2 annotations added.');
  // A PDF that is already in Survey is not put in twice, and is not called added.
  assert.equal(words({}, {}), '1 drawing added.');
  assert.equal(words({ alreadyHere: ['A101.pdf'] }, {}), 'A101.pdf is already in Survey.');
  assert.equal(words({ documents: [{}, {}, {}], alreadyHere: ['A101.pdf', 'A102.pdf'] }, {}), '1 drawing added. 2 drawings are already in Survey.');
  assert.equal(words({ documents: [{}, {}], alreadyHere: ['A101.pdf', 'A101.pdf'] }, {}), 'A101.pdf is already in Survey.');
  assert.equal(arrivalDocument({ documents: [{ documentId: 'cover', added: 0, updated: 0 }, { documentId: 'plan', added: 6, updated: 0 }] }), 'plan');
});

test('a plural finds its Category whatever its ending, and never another word', () => {
  for (const [one, many] of [['Door release', 'Door releases'], ['Glass break', 'Glass breaks'], ['Switch', 'Switches'], ['Battery', 'Batteries'], ['Glass', 'Glasses'], ['Bus', 'Buses'], ['Camera', 'cameras']]) {
    assert.equal(sameCategoryName(one, many), true, many);
    assert.equal(sameCategoryName(many, one), true, many);
  }
  for (const [a, b] of [['Glass', 'Glas'], ['Access', 'Acces'], ['Door', 'Door release'], ['Camera', '']]) assert.equal(sameCategoryName(a, b), false, a);
  const type = (name) => matchTypes([{ id: 'x', name }], { modules: [{ id: 'm', categories: [{ id: 'one', name: 'Door release' }, { id: 'many', name: 'Door releases' }] }] }).categoryFor.x.categoryId;
  assert.equal(type('Door releases'), 'many');
  assert.equal(type('door release'), 'one');
});

test('a Category Plot renamed is found by a later direct walk under its walk name', () => {
  const device = (id, typeId) => ({ id, suite_device_id: id, node_type_id: typeId });
  const job = { walk: { id: 'j', name: 'Job' }, nodeTypes: [{ id: 'jt', name: 'Data outlets', aliases: ['Network drop'] }], floors: [{ nodes: [device('d1', 'jt')] }] };
  const direct = { walk: { id: 'w' }, nodeTypes: [{ id: 'wt', name: 'Network drop' }], floors: [{ nodes: [device('d9', 'wt')] }] };
  let n = 0;
  const made = templateFromJob(job, [], (kind) => `${kind}-${n += 1}`);
  const category = made.modules[0].categories[0];
  assert.equal(category.name, 'Data outlets', "Plot's name stays");
  const target = { categoryId: category.id, moduleId: made.modules[0].id };
  // By the devices that are here.
  const { markers } = buildWalkMarkers({ nodes: job.floors[0].nodes, nodeTypes: job.nodeTypes, template: made, moduleId: target.moduleId, categoryFor: { jt: target }, newId: () => 'm1' });
  assert.deepEqual(planArrival({ walk: direct, templates: [made], markers: Object.values(markers) }).categoryFor.wt, target);
  // By the link the person picked, with those devices gone.
  const kept = Object.fromEntries(linksToKeep([{ nodeTypeId: 'jt', nodeTypeName: 'Data outlets', ...target }], job).map(({ name, ...link }) => [name.toLowerCase(), link]));
  assert.deepEqual(Object.keys(kept), ['network drop', 'data outlets']);
  assert.deepEqual(planArrival({ walk: direct, templates: [made], markers: [], kept }).categoryFor.wt, target);
});
