// #2276: Live talk wrote N on every line of D-117 after "lock installed,
// yes". The realtime voice model doesn't always follow the set_answers
// schema; when `answers` came in another shape it was dropped without a
// word, and all_lines alone wrote every line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSurveyAgentToolbox, readAnswers } from '../src/agent/surveyAgentTools.js';

const TEMPLATE = {
  name: 'Security',
  answerSet: [{ value: 'Y', tone: 'good' }, { value: 'N', tone: 'bad' }, { value: 'N/A', tone: 'neutral' }],
  modules: [{
    id: 'mod-1',
    name: 'Installation',
    categories: [{
      id: 'cat-door',
      name: 'Door',
      checklist: [
        { id: 'chk-lock', text: 'Lock installed' },
        { id: 'chk-reader', text: 'Card reader installed' },
        { id: 'chk-power', text: 'Power at the door' },
        { id: 'chk-cable', text: 'Cables pulled' },
      ],
    }],
  }],
};

function setup() {
  const markers = { m117: { name: 'D-117', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {} } };
  const writes = [];
  const bridge = {
    template: TEMPLATE,
    markers,
    documentId: 'doc-1',
    canEdit: true,
    setAnswers: (id, answers) => {
      writes.push(answers);
      const responses = { ...markers[id].checklistResponses };
      for (const a of answers) responses[a.checklistItemId] = { selection: a.value };
      markers[id] = { ...markers[id], checklistResponses: responses };
    },
    updateNote: (id, updater) => { markers[id] = { ...markers[id], note: updater(markers[id].note || {}) }; },
    setEntity: () => {},
  };
  return { box: createSurveyAgentToolbox({ getBridge: () => bridge }), markers, writes };
}

const answersOf = (markers) => Object.fromEntries(Object.entries(markers.m117.checklistResponses).map(([k, v]) => [k, v.selection]));

test('answers sent as a JSON string, one object or a map are read as the list', async () => {
  for (const answers of [
    '[{"checklist_item_id":"chk-lock","value":"Y"}]',
    { checklist_item_id: 'chk-lock', value: 'Y' },
    { 'chk-lock': 'Y' },
  ]) {
    const { box, markers } = setup();
    const result = await box.run('set_answers', { item_id: 'm117', answers, all_lines: null });
    assert.equal(result.isError, false, JSON.stringify(answers));
    assert.deepEqual(answersOf(markers), { 'chk-lock': 'Y' }, JSON.stringify(answers));
  }
});

test('answers in a shape that cannot be read change nothing, even with all_lines', async () => {
  for (const answers of ['lock yes', 42, [{ value: 'Y' }], ['Y']]) {
    const { box, markers, writes } = setup();
    const result = await box.run('set_answers', { item_id: 'm117', answers, all_lines: 'N' });
    assert.equal(result.isError, true, JSON.stringify(answers));
    assert.match(result.content, /answers must be a list/);
    assert.equal(writes.length, 0, JSON.stringify(answers));
    assert.deepEqual(answersOf(markers), {});
  }
});

test('a map answer plus all_lines writes the named line its own value', async () => {
  const { box, markers } = setup();
  await box.run('set_answers', { item_id: 'm117', answers: { 'chk-lock': 'Y' }, all_lines: 'N' });
  assert.deepEqual(answersOf(markers), { 'chk-lock': 'Y', 'chk-reader': 'N', 'chk-power': 'N', 'chk-cable': 'N' });
});

test('readAnswers: null and empty mean no answers; the list is copied', () => {
  assert.deepEqual(readAnswers(null), []);
  assert.deepEqual(readAnswers(undefined), []);
  assert.deepEqual(readAnswers(''), []);
  assert.deepEqual(readAnswers([]), []);
  const list = [{ checklist_item_id: 'a', value: 'Y' }];
  const read = readAnswers(list);
  assert.deepEqual(read, list);
  assert.notEqual(read[0], list[0]);
});

// The tester's shapes (survey-2329.md): Talk had set Card reader = Y, then
// Live sent all_lines "N" with an empty or null list. all_lines sent alone
// only fills unanswered lines; it never changes an answered one.
test('all_lines alone never overwrites an answered line', async () => {
  for (const answers of [null, [], '[]', undefined]) {
    const { box, markers } = setup();
    markers.m117.checklistResponses = { 'chk-reader': { selection: 'Y' } };
    const result = await box.run('set_answers', { item_id: 'm117', answers, all_lines: 'N' });
    assert.equal(result.isError, false, JSON.stringify(answers));
    assert.deepEqual(answersOf(markers), { 'chk-lock': 'N', 'chk-reader': 'Y', 'chk-power': 'N', 'chk-cable': 'N' }, JSON.stringify(answers));
    assert.match(result.content, /Set 3 answers on D-117\. Kept the answered line .*: Card reader installed = Y\./);
  }
});

test('all_lines alone on a fully answered item changes nothing and says so', async () => {
  const { box, markers, writes } = setup();
  markers.m117.checklistResponses = Object.fromEntries(['chk-lock', 'chk-reader', 'chk-power', 'chk-cable'].map((id) => [id, { selection: 'Y' }]));
  const result = await box.run('set_answers', { item_id: 'm117', answers: null, all_lines: 'N' });
  assert.equal(result.isError, true);
  assert.match(result.content, /already has an answer.*Nothing changed\./);
  assert.equal(writes.length, 0);
});

test('all_lines alone on a fresh item still answers every line ("it works")', async () => {
  const { box, markers } = setup();
  const result = await box.run('set_answers', { item_id: 'm117', answers: null, all_lines: 'Y' });
  assert.equal(result.isError, false);
  assert.deepEqual(answersOf(markers), { 'chk-lock': 'Y', 'chk-reader': 'Y', 'chk-power': 'Y', 'chk-cable': 'Y' });
});
