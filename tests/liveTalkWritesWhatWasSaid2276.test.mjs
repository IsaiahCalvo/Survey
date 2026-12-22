// #2276: with "Door 117, lock installed, yes" heard right, the realtime voice
// model sent set_answers with all_lines "N" and every line of D-117 was
// written N; "VAV-12 is noisy" was kept as the note "No unusual noise.".
// Live talk now gives the toolbox the words it heard, and answers the words
// contradict are not written. #2149: a live reply that claims a write no
// tool made is checked, as a typed one is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveTalk, liveClaim } from '../src/agent/liveTalk.js';
import { createSurveyAgentToolbox } from '../src/agent/surveyAgentTools.js';
import { heardForLines, saidFine } from '../src/agent/saidLines.js';

const lines = (list) => list.map(([id, text]) => ({ id, text }));
const templateOf = (moduleName) => ({
  name: 'Security',
  answerSet: [{ value: 'Y', tone: 'good' }, { value: 'N', tone: 'bad' }, { value: 'N/A', tone: 'neutral' }],
  modules: [{ id: 'm', name: moduleName, categories: [
    { id: 'door', name: 'Door', checklist: lines([['lock', 'Lock installed'], ['reader', 'Card reader installed'], ['power', 'Power at the door'], ['cable', 'Cables pulled']]) },
    { id: 'cam', name: 'Camera', checklist: lines([['mount', 'Mounted'], ['aim', 'Aimed'], ['ccable', 'Cables pulled']]) },
    { id: 'hvac', name: 'HVAC', checklist: lines([['noise', 'No unusual noise']]) },
  ] }],
});

// The real toolbox behind a fake call: speak(words, call, reply).
async function liveOn(moduleName = 'Installation') {
  const item = (name, categoryId) => ({ name, moduleId: 'm', categoryId, checklistResponses: {}, note: null });
  const markers = { m117: item('D-117', 'door'), m118: item('D-118', 'door'), cam: item('CAM-2-14', 'cam'), vav: item('VAV-12', 'hvac') };
  const bridge = {
    template: templateOf(moduleName), markers, documentId: 'doc', canEdit: true,
    setAnswers: (id, answers) => {
      const responses = { ...markers[id].checklistResponses };
      for (const a of answers) responses[a.checklistItemId] = { selection: a.value };
      markers[id] = { ...markers[id], checklistResponses: responses };
    },
    updateNote: (id, fn) => { markers[id] = { ...markers[id], note: fn(markers[id].note || {}) }; },
  };
  const channel = { readyState: 'open', send: (raw) => sent.push(JSON.parse(raw)), onmessage: null };
  const sent = [];
  const events = [];
  const timers = [];
  const live = createLiveTalk({
    call: async () => ({ key: 'k', calls_url: 'https://example.test', live_id: 'id', max_seconds: 900 }),
    makeToolbox: ({ heard }) => createSurveyAgentToolbox({ getBridge: () => bridge, documentId: 'doc', heard }),
    onEvent: (e) => events.push(e),
    open: async () => ({ getTracks: () => [] }),
    connect: async () => ({ channel, close() {} }),
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimer: () => {},
  });
  await live.start({});
  let n = 0;
  const emit = async (event) => {
    channel.onmessage({ data: JSON.stringify(event) });
    await new Promise((r) => setTimeout(r, 5));
  };
  const starts = async (id = `i${n += 1}`) => { await emit({ type: 'input_audio_buffer.speech_started', item_id: id }); return id; };
  const words = (id, transcript) => emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: id, transcript });
  const says = async (text) => words(await starts(), text);
  const calls = async (args, name = 'set_answers') => {
    await emit({ type: 'response.created', response: {} });
    await emit({ type: 'response.done', response: { status: 'completed', output: [{ type: 'function_call', name, call_id: `c${n += 1}`, arguments: JSON.stringify(args) }] } });
    return sent.filter((e) => e.item?.type === 'function_call_output').at(-1)?.item.output;
  };
  const replies = async (transcript, response = { status: 'completed', output: [] }) => {
    await emit({ type: 'response.created', response: {} });
    await emit({ type: 'response.output_audio_transcript.done', transcript });
    await emit({ type: 'response.done', response });
  };
  const answers = (id) => Object.fromEntries(Object.entries(markers[id].checklistResponses).map(([k, v]) => [k, v.selection]));
  return { markers, sent, events, timers, emit, starts, words, says, calls, replies, answers };
}

for (const moduleName of ['Installation', 'Final']) {
  test(`the reported call writes no N: "Door 117, lock installed, yes" (${moduleName})`, async () => {
    const l = await liveOn(moduleName);
    await l.says('Door 117, lock installed, yes.');
    for (const args of [{ all_lines: 'N', answers: null }, { all_lines: 'N', answers: [] }, { answers: [{ checklist_item_id: 'lock', value: 'N' }] }]) {
      const out = await l.calls({ item_name: 'D-117', ...args });
      assert.match(out, /^Error: Nothing set/, JSON.stringify(args));
      assert.deepEqual(l.answers('m117'), {}, JSON.stringify(args));
    }
    // With a note too: the note may stay, the N's may not.
    await l.calls({ item_name: 'D-117', all_lines: 'N', note: 'Lock is in.' });
    assert.deepEqual(l.answers('m117'), {});
    // What was said still goes in, on its own line only.
    await l.calls({ item_name: 'D-117', answers: [{ checklist_item_id: 'lock', value: 'Y' }], all_lines: 'N' });
    assert.deepEqual(l.answers('m117'), { lock: 'Y' });
    await l.calls({ item_name: 'D-117', all_lines: 'Y' });
    assert.deepEqual(l.answers('m117'), { lock: 'Y' }, '"lock installed" is not the whole door');
  });
}

test('"power yes" and "mounted on the mullion" write no N either', async () => {
  const l = await liveOn();
  await l.says('Door 117, power yes.');
  await l.calls({ item_name: 'D-117', all_lines: 'N' });
  assert.deepEqual(l.answers('m117'), {});
  await l.replies('Door 117: power yes?');
  await l.says('Camera CAM-2-14 is mounted on the mullion.');
  await l.calls({ item_name: 'CAM-2-14', all_lines: 'N' });
  assert.deepEqual(l.answers('cam'), {});
  await l.calls({ item_name: 'CAM-2-14', answers: [{ checklist_item_id: 'mount', value: 'Y' }] });
  assert.deepEqual(l.answers('cam'), { mount: 'Y' });
});

test('"noisy" is never kept as the line\'s own words, "No unusual noise."', async () => {
  const l = await liveOn();
  await l.says('VAV-12 on floor two is noisy.');
  assert.match(await l.calls({ item_name: 'VAV-12', note: 'No unusual noise.' }), /only a checklist line's own words/);
  assert.match(await l.calls({ item_id: 'vav', text: 'No unusual noise' }, 'add_note'), /only a checklist line's own words/);
  assert.equal(l.markers.vav.note, null);
  await l.calls({ item_name: 'VAV-12', note: 'Noisy.' });
  assert.equal(l.markers.vav.note.text, 'Noisy.');
});

test('a real no is still written N', async () => {
  const l = await liveOn();
  await l.says('Door 117, lock installed, but the reader is missing and no cables.');
  await l.calls({ item_name: 'D-117', answers: [{ checklist_item_id: 'lock', value: 'Y' }, { checklist_item_id: 'reader', value: 'N' }, { checklist_item_id: 'cable', value: 'N' }] });
  assert.deepEqual(l.answers('m117'), { lock: 'Y', reader: 'N', cable: 'N' });
  await l.replies('Door 117: lock yes, reader and cables no.');
  await l.says('Door 118 is not installed at all.');
  await l.calls({ item_name: 'D-118', all_lines: 'N' });
  assert.deepEqual(l.answers('m118'), { lock: 'N', reader: 'N', power: 'N', cable: 'N' });
});

test('a thought in two goes, and a "which door?" in between, keep their words', async () => {
  const l = await liveOn('Final');
  await l.says('Lock installed, yes.');
  await l.replies('Which door?');
  await l.says('117.');
  await l.calls({ item_name: 'D-117', answers: [{ checklist_item_id: 'lock', value: 'Y' }] });
  assert.deepEqual(l.answers('m117'), { lock: 'Y' });
  await l.replies('Door 117: lock yes.');
  // Used up: the next turn cannot answer the lock again.
  await l.says('Door 118.');
  await l.calls({ item_name: 'D-118', answers: [{ checklist_item_id: 'lock', value: 'Y' }] });
  assert.deepEqual(l.answers('m118'), {});
  // Talked over: both goes count.
  await l.says('Door 118, cables');
  await l.replies('Door', { status: 'cancelled', output: [] });
  await l.says('are pulled.');
  await l.calls({ item_name: 'D-118', answers: [{ checklist_item_id: 'cable', value: 'Y' }] });
  assert.deepEqual(l.answers('m118'), { cable: 'Y' });
});

test('words that never arrive: nothing is written, and the next turn is not held up', async () => {
  const l = await liveOn();
  await l.starts('lost');
  await l.emit({ type: 'response.created', response: {} });
  await l.emit({ type: 'response.done', response: { status: 'completed', output: [{ type: 'function_call', name: 'set_answers', call_id: 'x', arguments: '{"item_name":"D-117","all_lines":"N"}' }] } });
  l.timers.find((t) => t.ms === 3000).fn();
  await new Promise((r) => setTimeout(r, 5));
  assert.match(l.sent.filter((e) => e.item?.type === 'function_call_output').at(-1).item.output, /isn't written down yet, so nothing was set/);
  await l.replies('Say that again?');
  await l.says('Door 117 cables pulled');
  await l.calls({ item_name: 'D-117', answers: [{ checklist_item_id: 'cable', value: 'Y' }] });
  assert.deepEqual(l.answers('m117'), { cable: 'Y' });
});

test('a bang with no words in it does not lose what was just said', async () => {
  const l = await liveOn();
  await l.says('Door 117 cables pulled');
  await l.words(await l.starts(), '');
  await l.calls({ item_name: 'D-117', answers: [{ checklist_item_id: 'cable', value: 'Y' }] });
  assert.deepEqual(l.answers('m117'), { cable: 'Y' });
});

test('#2149: "Door 117: lock yes." with nothing written is checked, then put right out loud', async () => {
  const l = await liveOn();
  await l.says('Mark D-117 lock installed');
  await l.replies('Door 117: lock yes.');
  assert.equal(l.events.filter((e) => e.type === 'reply').length, 0);
  assert.match(l.sent.at(-2).item.content[0].text, /nothing changed this turn/);
  assert.deepEqual(l.sent.at(-1), { type: 'response.create' });
  await l.replies('Marked the lock on door 117.');
  assert.equal(l.events.filter((e) => e.type === 'reply').at(-1).text, 'I did not change anything.');
  assert.match(l.sent.at(-1).response.instructions, /I did not change anything/);
  // That line is heard, not shown twice.
  await l.replies('I did not change anything.', { status: 'completed', output: [], metadata: { survey: 'truth' } });
  assert.equal(l.events.filter((e) => e.type === 'reply').length, 1);
});

test('#2149: after the check the model may still make the write', async () => {
  const l = await liveOn();
  await l.says('Mark D-117 lock installed');
  await l.replies('Recorded.');
  await l.calls({ item_name: 'D-117', answers: [{ checklist_item_id: 'lock', value: 'Y' }] });
  await l.replies('Door 117: lock yes.');
  const reply = l.events.filter((e) => e.type === 'reply').at(-1);
  assert.equal(reply.text, 'Door 117: lock yes.');
  assert.equal(reply.changes.length, 1);
});

test('liveClaim: answers to questions, questions and real writes are not claims', () => {
  assert.equal(liveClaim('Door 117: lock yes.', { words: 'mark the lock' }), 'write');
  assert.equal(liveClaim('Door 117: lock yes.', { wrote: true, words: 'mark the lock' }), null);
  assert.equal(liveClaim('Door 117: lock yes.', { did: { ran: true }, words: 'door 117' }), null);
  assert.equal(liveClaim('Door 117: lock yes.', { did: { ran: true, refused: true }, words: 'door 117' }), 'write');
  assert.equal(liveClaim('CAM-2-14: mounted.', { words: 'camera is mounted' }), 'write');
  assert.equal(liveClaim('VAV-12 is not unusual noise.', { did: { refused: true }, words: 'it is noisy' }), 'write');
  assert.equal(liveClaim('There is no D-9 in this survey.', { did: { refused: true }, words: 'D-9 lock yes' }), null);
  assert.equal(liveClaim('Door 117: lock yes.', { words: 'what is on door 117' }), null);
  assert.equal(liveClaim('Which door: 117 or 118?', { words: 'lock yes' }), null);
  assert.equal(liveClaim('I did not change anything.', { words: 'lock yes' }), null);
});

test('saidFine: only plain good words, and only for the line they are about', () => {
  const all = ['Lock installed', 'Card reader installed', 'Power at the door', 'Cables pulled'];
  const fine = (heard, line) => saidFine(heard, { line, lines: all, shared: ['D-117', 'Door'] });
  assert.equal(fine('Door 117, lock installed, yes', all[0]), true);
  assert.equal(fine('Door 117: lock, reader and cables: yes', all[0]), true);
  assert.equal(fine('Door 117 has power', all[2]), true);
  assert.equal(fine('Is the lock installed?\nYes', all[0]), true);
  for (const [heard, line] of [
    ['lock installed, no', all[0]], ['the lock isn’t installed', all[0]], ['lock installed but it hangs', all[0]],
    ['lock hanging, reader installed', all[0]], ['lock, reader no', all[0]], ['reader installed, cables loose', all[3]],
    ['the lock is held on with tape, reader installed', all[0]], ['Is the lock missing?\nYes', all[0]], ['door 117', all[0]],
  ]) assert.equal(fine(heard, line), false, heard);
  assert.equal(saidFine('Door 117, lock installed, yes'), true);
  assert.equal(saidFine('only the lock is installed'), false);
});

test('heardForLines: what a question was about counts until it is written', () => {
  const ask = [{ role: 'user', content: 'Lock installed\n[Selected item: D-1 (id a)]' }, { role: 'assistant', content: 'Which door?' }];
  assert.equal(heardForLines('117', ask), 'Lock installed\nWhich door?\n117');
  const call = { role: 'assistant', content: null, tool_calls: [{ id: 't', function: { name: 'set_answers', arguments: '{}' } }] };
  const turn = (content) => [ask[0], call, { role: 'tool', tool_call_id: 't', content }, ask[1]];
  assert.equal(heardForLines('117', turn('Set 1 answer.')), 'Which door?\n117');
  assert.equal(heardForLines('117', turn('Error: Several items match.')), 'Lock installed\nWhich door?\n117');
});
