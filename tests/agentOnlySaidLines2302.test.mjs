// #2302: typed turns answered lines the person never spoke about. "D-1-17
// has no power at the door" set Cables Pulled, Frame and Door to Y; "D-1-01
// has a broken door closer" set Power at door = Y. With the turn's words,
// set_answers writes only lines whose own words were said.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSurveyAgentToolbox } from '../src/agent/surveyAgentTools.js';
import { allLinesSaid, heardForLines, lineWasSaid, rootOf } from '../src/agent/saidLines.js';

function setup(heard) {
  const template = {
    name: 'Doors',
    modules: [{ id: 'm', name: 'Installation', categories: [
      { id: 'door', name: 'Door', checklist: [{ id: 'cable', text: 'Cables Pulled' }, { id: 'frame', text: 'Frame Installed & Prepped' }, { id: 'hung', text: 'Door Installed & Prepped' }] },
      { id: 'pwr', name: 'Access door', checklist: [{ id: 'power', text: 'Power at door' }, { id: 'closer', text: 'Closer works' }] },
    ] }],
  };
  const markers = {
    d117: { name: 'D-1-17', moduleId: 'm', categoryId: 'door', checklistResponses: {}, note: null },
    d101: { name: 'D-1-01', moduleId: 'm', categoryId: 'pwr', checklistResponses: { power: { selection: 'N' } }, note: null },
  };
  const writes = [];
  const bridge = {
    template, markers, documentId: 'doc', canEdit: true, selectedMarkerId: null,
    setAnswers: (id, answers) => { writes.push([id, answers.map((a) => `${a.checklistItemId}=${a.value}`)]); },
    updateNote: (id, fn) => { markers[id] = { ...markers[id], note: fn(markers[id].note) }; },
  };
  const box = createSurveyAgentToolbox({ getBridge: () => bridge, heard });
  return { box, writes, markers };
}

test('"no power at the door" with all lines Y writes nothing and says why (the reported case)', async () => {
  const { box, writes } = setup('D-1-17 has no power at the door');
  const r = await box.run('set_answers', { item_id: 'd117', all_lines: 'Y' });
  assert.equal(r.isError, true);
  assert.match(r.content, /Nothing set: the person did not speak about "every line"/);
  assert.deepEqual(writes, []);
});

test('a broken closer never sets "Door Installed & Prepped"; the note still goes in', async () => {
  const { box, writes, markers } = setup('D-1-17 has a broken door closer');
  const r = await box.run('set_answers', { item_id: 'd117', answers: [{ checklist_item_id: 'hung', value: 'Y' }], note: 'Broken door closer.' });
  assert.equal(r.isError, false);
  assert.deepEqual(writes, []);
  assert.match(r.content, /Not set, since the person did not speak about it: "Door Installed & Prepped"/);
  assert.match(markers.d117.note.text, /Broken door closer/);
});

test('a broken closer and rusted hinges never set "Power at door"; "closer" may answer its own line', async () => {
  const { box, writes } = setup('D-1-01 has a broken door closer and the hinges are rusted');
  await box.run('set_answers', { item_id: 'd101', answers: [{ checklist_item_id: 'power', value: 'Y' }, { checklist_item_id: 'closer', value: 'N' }] });
  assert.deepEqual(writes, [['d101', ['closer=N']]]);
});

test('lines the person names are written as before', async () => {
  const { box, writes } = setup('D-1-17 cables pulled yes, frame is installed');
  const r = await box.run('set_answers', { item_id: 'd117', answers: [{ checklist_item_id: 'cable', value: 'Y' }, { checklist_item_id: 'frame', value: 'Y' }] });
  assert.equal(r.isError, false);
  assert.deepEqual(writes, [['d117', ['cable=Y', 'frame=Y']]]);
  assert.doesNotMatch(r.content, /Not set/);
});

test('"all done" may answer every line', async () => {
  const { box, writes } = setup('D-1-17 all done');
  await box.run('set_answers', { item_id: 'd117', all_lines: 'Y' });
  assert.deepEqual(writes, [['d117', ['cable=Y', 'frame=Y', 'hung=Y']]]);
});

test('"D-1-17 is installed" covers every line of an installation module, as the module rules say', async () => {
  const { box, writes } = setup('D-1-17 is installed');
  await box.run('set_answers', { item_id: 'd117', all_lines: 'Y' });
  assert.deepEqual(writes, [['d117', ['cable=Y', 'frame=Y', 'hung=Y']]]);
});

test('a yes to the agent\'s question answers the line it asked about', async () => {
  const heard = heardForLines('yes', [{ role: 'user', content: 'D-1-17' }, { role: 'assistant', content: 'Are the cables pulled on D-1-17?' }]);
  const { box, writes } = setup(heard);
  await box.run('set_answers', { item_id: 'd117', answers: [{ checklist_item_id: 'cable', value: 'Y' }, { checklist_item_id: 'frame', value: 'Y' }] });
  assert.deepEqual(writes, [['d117', ['cable=Y']]]);
});

test('with no words (a tap, WebMCP, offline rules) nothing is held back', async () => {
  const { box, writes } = setup(null);
  await box.run('set_answers', { item_id: 'd117', all_lines: 'Y' });
  assert.equal(writes.length, 1);
});

test('the words rule: roots, shared words, all-lines words', () => {
  assert.equal(rootOf('Pulled'), rootOf('pull'));
  assert.equal(rootOf('cables'), rootOf('cable'));
  assert.equal(rootOf('Prepped'), rootOf('prep'));
  assert.equal(rootOf('closer'), rootOf('close'));
  assert.notEqual(rootOf('door'), rootOf('power'));
  assert.equal(lineWasSaid('Cables Pulled', 'the cable is pulled'), true);
  assert.equal(lineWasSaid('Door Installed & Prepped', 'broken door closer', { shared: ['Door', 'D-1-17'] }), false);
  assert.equal(lineWasSaid('Power at door', 'no power at the door', { shared: ['Door'] }), true);
  assert.equal(allLinesSaid('fully installed'), true);
  assert.equal(allLinesSaid('no power at the door', 'Installation'), false);
  assert.equal(allLinesSaid('D-117 installed', 'Installation'), true);
  assert.equal(allLinesSaid('D-117 installed', 'Inspection'), false);
  assert.equal(allLinesSaid('no power', 'Commissioning'), true);
  assert.equal(heardForLines('yes', [{ role: 'assistant', content: 'Done.' }]), 'yes');
});
