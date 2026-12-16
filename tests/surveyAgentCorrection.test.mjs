import test from 'node:test';
import assert from 'node:assert/strict';
import { createSurveyAgentToolbox } from '../src/agent/surveyAgentTools.js';

const answer = { checklist_item_id: 'reader', value: 'Y' };
const prior = { itemId: 'old', fields: [{ type: 'answer', id: 'reader', after: 'Y' }, { type: 'autoEntity' }] };

function setup({ heard = 'No, D-118.', kept = 0, previousChange = prior, duplicate = false, existing = false } = {}) {
  const writes = [];
  const marker = name => ({ name, moduleId: 'm', categoryId: 'doors', checklistResponses: {} });
  const markers = { old: marker('D-117'), next: marker('D-118'), other: marker('D-119') };
  if (duplicate) markers.duplicate = marker('D-118');
  if (existing) markers.next.checklistResponses.reader = { selection: 'N' };
  const bridge = {
    documentId: 'doc', canEdit: true, markers,
    template: { modules: [{ id: 'm', name: 'Site', categories: [{
      id: 'doors', name: 'Doors', checklist: [{ id: 'reader', text: 'Card reader' }, { id: 'power', text: 'Power at door' }],
    }] }] },
    setAnswers: (id, answers) => writes.push([id, answers]),
  };
  const box = createSurveyAgentToolbox({
    getBridge: () => bridge,
    heard,
    undoLastTurn: () => ({ previousChange, reverted: 1, kept }),
  });
  const write = (item_id = 'next', answers = [answer]) => box.run('set_answers', { item_id, answers });
  return { writes, box, write };
}

test('after Undo, a tag correction can repeat only the same line and value once', async () => {
  const { box, writes, write } = setup();
  assert.equal((await write()).isError, true);
  await box.run('undo_last_turn', {});
  await box.run('find_items', { query: 'D-118' });
  assert.equal((await write()).isError, false);
  assert.equal((await write()).isError, true);
  assert.deepEqual(writes, [['next', [{ checklistItemId: 'reader', value: 'Y' }]]]);
});

for (const [reason, opts, id, answers] of [
  ['different tag', {}, 'other'],
  ['wrong line', {}, 'next', [{ ...answer, checklist_item_id: 'power' }]],
  ['changed answer', {}, 'next', [{ ...answer, value: 'N' }]],
  ['extra line', {}, 'next', [answer, { ...answer, checklist_item_id: 'power' }]],
  ['partial undo', { kept: 1 }],
  ['existing answer', { existing: true }],
  ['ambiguous destination', { duplicate: true }],
  ['no prior answer', { previousChange: null }],
  ['multiple prior fields', { previousChange: { ...prior, fields: [...prior.fields, { type: 'note' }] } }],
  ['ordinary mention', { heard: 'D-118.' }],
  ['unrelated issue', { heard: 'No, D-118 has no power.' }],
]) test('a correction refuses a ' + reason, async () => {
  const { box, write, writes } = setup(opts);
  await box.run('undo_last_turn', {});
  assert.equal((await write(id, answers)).isError, true);
  assert.deepEqual(writes, []);
});

test('a pending or new turn cannot reuse the previous correction', async () => {
  for (const method of ['setTurnPending', 'setTurnText']) {
    const { box, write, writes } = setup();
    await box.run('undo_last_turn', {});
    box[method]('No, D-118.');
    assert.equal((await write()).isError, true);
    assert.deepEqual(writes, []);
  }
});
