// A line its condition hides is left out of every count outside the card too:
// the reports' summary, the tap card and the Survey agent. With the flag off
// every line counts, in all of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSurveyAgentToolbox } from '../src/agent/surveyAgentTools.js';
import { summarizeSurvey } from '../src/services/surveySummary.js';
import { markerTapCardModel } from '../src/survey/markerTapCard.js';

const template = {
  name: 'Security',
  answerSet: [{ value: 'Y', tone: 'good' }, { value: 'N', tone: 'bad' }, { value: 'N/A', tone: 'neutral' }],
  modules: [{ id: 'mod', name: 'Install', categories: [{ id: 'cat', name: 'Door', checklist: [
    { id: 'reader', text: 'Has a reader' },
    { id: 'osdp', text: 'Reader wired', showIf: { itemId: 'reader', value: 'Y' } },
    { id: 'why', text: 'Reader signed off', showIf: { itemId: 'osdp', value: 'Y' } },
    { id: 'lock', text: 'Lock installed' },
  ] }] }],
};
const sel = (o) => Object.fromEntries(Object.entries(o).map(([k, selection]) => [k, { selection }]));
const door = (answers) => ({ name: 'D-1', moduleId: 'mod', categoryId: 'cat', pageNumber: 1, checklistResponses: sel(answers) });
const boxFor = (markers, conditionalLines) => {
  const wrote = [];
  const bridge = {
    template, markers, documentId: 'doc', canEdit: true,
    setAnswers: (id, answers) => {
      wrote.push(...answers.map((a) => `${a.checklistItemId}=${a.value}`));
      markers[id] = { ...markers[id], checklistResponses: { ...markers[id].checklistResponses, ...sel(Object.fromEntries(answers.map((a) => [a.checklistItemId, a.value]))) } };
    },
  };
  return { wrote, box: createSurveyAgentToolbox({ getBridge: () => bridge, conditionalLines }) };
};

test('an item with every shown line answered is done; a hidden bad answer is no issue', () => {
  const markers = { d: door({ reader: 'N/A', osdp: 'N', lock: 'Y' }) };
  const on = summarizeSurvey({ template, markers, rows: true, conditionalLines: true });
  assert.deepEqual([on.totals.done, on.totals.partly, on.totals.withIssues], [1, 0, 0]);
  assert.deepEqual([on.categories[0].rows[0].answered, on.categories[0].rows[0].total], [2, 2]);
  const off = summarizeSurvey({ template, markers, rows: true });
  assert.deepEqual([off.totals.done, off.totals.partly, off.totals.withIssues], [0, 1, 1]);
  assert.equal(off.categories[0].rows[0].total, 4);
});

test('the tap card follows the flag like the Survey panel', () => {
  const marker = door({ reader: 'N' });
  assert.deepEqual(markerTapCardModel(marker, template, { conditionalLines: true }).lines.map((l) => l.id), ['reader', 'lock']);
  assert.equal(markerTapCardModel(marker, template).lines.length, 4);
});

test('the agent reads and counts only the lines the card shows', async () => {
  const { box } = boxFor({ d: door({ reader: 'N', lock: 'Y' }) }, true);
  assert.deepEqual(JSON.parse((await box.run('get_item', { item_id: 'd' })).content).checklist.map((l) => l.id), ['reader', 'lock']);
  assert.equal(JSON.parse((await box.run('survey_status', { all_pages: true })).content).done, 1);
  const off = boxFor({ d: door({ reader: 'N', lock: 'Y' }) });
  assert.equal(JSON.parse((await off.box.run('get_item', { item_id: 'd' })).content).checklist.length, 4);
  assert.equal(JSON.parse((await off.box.run('survey_status', { all_pages: true })).content).done, 0);
});

test('"everything" answers the lines that show, and those the answers open', async () => {
  const no = boxFor({ d: door({}) }, true);
  await no.box.run('set_answers', { item_id: 'd', answers: [], all_lines: 'N' });
  assert.deepEqual(no.wrote, ['reader=N', 'lock=N']);
  const yes = boxFor({ d: door({}) }, true);
  await yes.box.run('set_answers', { item_id: 'd', answers: [], all_lines: 'Y' });
  assert.deepEqual(yes.wrote, ['reader=Y', 'osdp=Y', 'why=Y', 'lock=Y']);
  const named = boxFor({ d: door({}) }, true);
  await named.box.run('set_answers', { item_id: 'd', answers: [{ checklist_item_id: 'reader', value: 'N' }], all_lines: 'Y' });
  assert.deepEqual(named.wrote, ['reader=N', 'lock=Y']);
  const off = boxFor({ d: door({}) });
  await off.box.run('set_answers', { item_id: 'd', answers: [], all_lines: 'N' });
  assert.equal(off.wrote.length, 4);
});
