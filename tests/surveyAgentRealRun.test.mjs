// Faults found by running the voice agent on the real model (2026-12-22).
import assert from 'node:assert/strict';
import test from 'node:test';
import { runSurveyAgentTurn } from '../src/agent/surveyAgentClient.js';
import { createSurveyAgentToolbox, deleteAskedFor } from '../src/agent/surveyAgentTools.js';

const template = {
  name: 'Doors',
  modules: [{
    id: 'mod',
    name: 'Installation',
    categories: [{
      id: 'cat',
      name: 'Door',
      checklist: [{ id: 'cable', text: 'Cables pulled' }, { id: 'lock', text: 'Lock installed' }, { id: 'power', text: 'Power at the door' }],
    }],
  }],
};

function setup(marker = {}, extra = {}) {
  const markers = { d118: { name: 'D-118', moduleId: 'mod', categoryId: 'cat', pageNumber: 1, checklistResponses: {}, ...marker } };
  const writes = [];
  const bridge = {
    template,
    markers,
    canEdit: true,
    getCurrentPage: () => 1,
    setAnswers: (id, answers) => writes.push(...answers.map((a) => `${a.checklistItemId}=${a.value}`)),
    updateNote: () => {},
  };
  return { writes, markers, box: createSurveyAgentToolbox({ getBridge: () => bridge, ...extra }) };
}

const toolCall = (name, args, id) => ({ message: { content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } });

test('"mark the door installed" leaves the line its own note calls faulty open', async () => {
  const { box, writes } = setup({ note: { text: 'No power.' } });
  box.setTurnText('mark D-118 installed');
  const out = await box.run('set_answers', { item_id: 'd118', answers: null, all_lines: 'Y' });
  assert.equal(out.isError, false);
  assert.deepEqual(writes, ['cable=Y', 'lock=Y']);
  assert.match(out.content, /Left open: "Power at the door"/);
});

test('naming the faulty line, or a fail answer, still answers it', async () => {
  const fixed = setup({ note: { text: 'No power.' } });
  // "All" beside the line by name: every line, that one too.
  fixed.box.setTurnText('D-118 is all installed and the power is on now');
  await fixed.box.run('set_answers', { item_id: 'd118', answers: null, all_lines: 'Y' });
  assert.deepEqual(fixed.writes, ['cable=Y', 'lock=Y', 'power=Y']);
  // A note that names the line with no fault holds nothing back.
  const plain = setup({ note: { text: 'Power comes from panel 3.' } });
  plain.box.setTurnText('mark D-118 installed');
  await plain.box.run('set_answers', { item_id: 'd118', answers: null, all_lines: 'Y' });
  assert.deepEqual(plain.writes, ['cable=Y', 'lock=Y', 'power=Y']);
});

test('only the faulty line left: nothing is set and the reason is said', async () => {
  const { box, writes } = setup({ note: { text: 'No power.' }, checklistResponses: { cable: { selection: 'Y' }, lock: { selection: 'Y' } } });
  box.setTurnText('mark D-118 installed');
  const out = await box.run('set_answers', { item_id: 'd118', answers: null, all_lines: 'Y' });
  assert.equal(out.isError, true);
  assert.deepEqual(writes, []);
  assert.match(out.content, /note says there is a fault/);
});

test('survey_status says which done items have a fail answer', async () => {
  const { box } = setup({ checklistResponses: { cable: { selection: 'Y' }, lock: { selection: 'Y' }, power: { selection: 'N' } } });
  const out = JSON.parse((await box.run('survey_status', { all_pages: true })).content);
  assert.equal(out.done, 1);
  assert.deepEqual(out.with_issues, { count: 1, items: [{ name: 'D-118', issues: ['Power at the door = N'] }] });
});

test('undo_last_turn names what was taken back', async () => {
  const { box } = setup({}, { undoLastTurn: () => ({ reverted: 2, kept: 0, labels: ['D-119: Cables pulled = Y; note "Frame is damaged."'] }) });
  assert.match((await box.run('undo_last_turn', {})).content, /D-119: Cables pulled = Y/);
});

test('the same look twice with nothing written tells the model to answer', async () => {
  const { box } = setup();
  const runs = [];
  const counted = { ...box, run: (name, args) => { runs.push(name); return box.run(name, args); } };
  const seen = [];
  const steps = [
    toolCall('find_items', { query: 'D-118' }, 'a'),
    toolCall('find_items', { query: 'D-118' }, 'b'),
    { message: { content: 'I cannot delete items.' } },
  ];
  const out = await runSurveyAgentTurn({
    userText: 'delete D-118',
    toolbox: counted,
    answerValues: ['Y', 'N'],
    call: async ({ messages }) => { seen.push(messages.at(-1).content); return steps.shift(); },
  });
  assert.equal(out.reply, 'I cannot delete items.');
  assert.equal(runs.filter((n) => n === 'find_items').length, 1);
  assert.match(seen[2], /Do not look again/);
});

test('the same look after a write reads again', async () => {
  const { box } = setup();
  const runs = [];
  const counted = { ...box, run: (name, args) => { runs.push(name); return box.run(name, args); } };
  const steps = [
    toolCall('get_item', { item_id: 'd118' }, 'a'),
    toolCall('set_answers', { item_id: 'd118', answers: [{ checklist_item_id: 'lock', value: 'Y' }] }, 'b'),
    toolCall('get_item', { item_id: 'd118' }, 'c'),
    { message: { content: 'Lock installed on D-118.' } },
  ];
  await runSurveyAgentTurn({ userText: 'D-118 lock installed', toolbox: counted, answerValues: ['Y', 'N'], call: async () => steps.shift() });
  assert.equal(runs.filter((n) => n === 'get_item').length, 2);
});

test('"delete C-1-02" is told there is no delete, and never presses Undo', async () => {
  const at = { names: ['C-1-02', 'C-1-01', 'D-117'], kinds: ['Camera', 'Door'] };
  assert.equal(deleteAskedFor('delete C-1-02', at), 'C-1-02');
  assert.equal(deleteAskedFor('Please remove the camera C-1-02 from the plan', at), 'C-1-02');
  assert.equal(deleteAskedFor('remove the note on D-117', at), null);
  assert.equal(deleteAskedFor('remove the lock on D-117, it is damaged', at), null);
  assert.equal(deleteAskedFor('D-117 needs its old reader removed', at), null);
  assert.equal(deleteAskedFor('delete that', at), null);

  let undone = 0;
  const { box } = setup({}, { undoLastTurn: () => { undone += 1; return { reverted: 1, kept: 0 }; } });
  const seen = [];
  const steps = [toolCall('undo_last_turn', {}, 'a'), { message: { content: 'I cannot delete D-118.' } }];
  await runSurveyAgentTurn({ userText: 'delete D-118', toolbox: box, answerValues: ['Y', 'N'], call: async ({ messages }) => { seen.push(messages.map((m) => m.content)); return steps.shift(); } });
  assert.match(seen[0].find((c) => /^delete D-118/.test(c)), /no tool that deletes an item/);
  assert.match(seen[1].at(-1), /Nothing was taken back/);
  assert.equal(undone, 0);
  for (const words of ['undo that', 'no, D-117', 'I meant 117', 'that was D-117', 'sorry, wrong door']) {
    box.setTurnText(words);
    assert.equal((await box.run('undo_last_turn', {})).isError, false, words);
  }
  // Other languages are not read by this rule.
  box.setTurnText('me equivoque de puerta', { lang: 'es' });
  assert.equal((await box.run('undo_last_turn', {})).isError, false);
});

test('the same note twice in one message is written once', async () => {
  const notes = [];
  const markers = { d118: { name: 'D-118', moduleId: 'mod', categoryId: 'cat', checklistResponses: {} } };
  const box = createSurveyAgentToolbox({ getBridge: () => ({ template, markers, canEdit: true, setAnswers: () => {}, updateNote: (id, fn) => { notes.push(fn({}).text); } }) });
  box.setTurnText('D-118 has no power');
  await box.run('set_answers', { item_id: 'd118', note: 'No power.' });
  const again = await box.run('set_answers', { item_id: 'd118', answers: [{ checklist_item_id: 'power', value: 'N' }], note: 'No power.' });
  assert.equal(again.isError, false);
  assert.match(again.content, /not added twice/);
  await box.run('add_note', { item_id: 'd118', text: 'No power.' });
  assert.deepEqual(notes, ['No power.']);
  box.setTurnText('D-118 has no power again');
  await box.run('add_note', { item_id: 'd118', text: 'No power.' });
  assert.equal(notes.length, 2);
});

test('a fault kept only as a note names the blank line it is about', async () => {
  const { box, writes } = setup();
  box.setTurnText('D-118 has no power');
  const out = await box.run('set_answers', { item_id: 'd118', note: 'No power.' });
  assert.match(out.content, /Still blank on this checklist: "Power at the door" \(id power\)/);
  assert.match(out.content, /set it to "N"/);
  assert.deepEqual(writes, [], 'only the note was written');
  const noted = setup();
  assert.match((await noted.box.run('add_note', { item_id: 'd118', text: 'No power.' })).content, /"Power at the door"/);
  // Answered in the same call, already answered, or no fault: nothing to say.
  const both = setup();
  both.box.setTurnText('D-118 has no power');
  assert.doesNotMatch((await both.box.run('set_answers', { item_id: 'd118', note: 'No power.', answers: [{ checklist_item_id: 'power', value: 'N' }] })).content, /Still blank/);
  const done = setup({ checklistResponses: { power: { selection: 'N' } } });
  assert.doesNotMatch((await done.box.run('add_note', { item_id: 'd118', text: 'No power.' })).content, /Still blank/);
  const plain = setup();
  assert.doesNotMatch((await plain.box.run('add_note', { item_id: 'd118', text: 'Power comes from panel 3.' })).content, /Still blank/);
});
