/* #2286: a photo question never called the look tool, yet the agent said it
   looked. Now a question asked with a photo attached runs ask_about_photo
   first and its answer goes into the turn; with photo questions off the turn
   is told it can't see the photo. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { asksAQuestion, photoLookNote, PHOTO_LOOK_MAX } from '../src/agent/photoQuestion.js';

const photo = (id, name = `${id}.jpg`) => ({ id, kind: 'photo', name });
const recorder = (reply = { isError: false, content: '{"photo":"door.jpg","answer":"Butt hinges, three of them."}' }) => {
  const calls = [];
  return { calls, run: async (name, input) => { calls.push({ name, input }); return reply; } };
};

test('a question with a photo attached looks at the photo before the turn', async () => {
  const toolbox = recorder();
  const note = await photoLookNote({ files: [photo('f1', 'door.jpg')], said: 'what hinge type is on this door?', photosOn: true, toolbox });
  assert.deepEqual(toolbox.calls, [{ name: 'ask_about_photo', input: { item_id: null, photo: null, attachment_id: 'f1', question: 'what hinge type is on this door?' } }]);
  assert.match(note, /ask_about_photo already looked/);
  assert.match(note, /Butt hinges, three of them/);
});

test('a failed look is said, never described', async () => {
  const toolbox = recorder({ isError: true, content: 'Photo questions are not on here.' });
  const note = await photoLookNote({ files: [photo('f1')], said: 'Is the reader mounted', photosOn: true, toolbox });
  assert.match(note, /could not look \(Photo questions are not on here\.\)/);
  // Said plainly, not "could not determine" (tester note on PR 2294).
  assert.match(note, /say plainly "I couldn't look at the photo just now\."/);
  assert.match(note, /don't describe the photo/);
});

test('photo questions off: the turn is told it cannot see the photo, and nothing is called', async () => {
  const toolbox = recorder();
  const note = await photoLookNote({ files: [photo('f1')], said: 'what is this?', photosOn: false, toolbox });
  assert.equal(toolbox.calls.length, 0);
  assert.match(note, /cannot see the attached photo.*Never say you looked/);
  // Asked about the photo with photo questions off: said first, not a deflection.
  assert.match(note, /first say plainly: "I can't see photos here\."/);
});

test('no look for a plain attach, a non-photo file, or no files', async () => {
  const toolbox = recorder();
  assert.equal(await photoLookNote({ files: [photo('f1')], said: 'attach this to D-1-17', photosOn: true, toolbox }), '');
  assert.equal(await photoLookNote({ files: [{ id: 'v1', kind: 'video', name: 'walk.mp4' }], said: 'what is this?', photosOn: true, toolbox }), '');
  assert.equal(await photoLookNote({ files: [], said: 'what is this?', photosOn: true, toolbox }), '');
  assert.equal(toolbox.calls.length, 0);
});

test('at most two photos are looked at for one question', async () => {
  const toolbox = recorder();
  await photoLookNote({ files: [photo('a'), photo('b'), photo('c')], said: 'which door is open?', photosOn: true, toolbox });
  assert.equal(PHOTO_LOOK_MAX, 2);
  assert.deepEqual(toolbox.calls.map((c) => c.input.attachment_id), ['a', 'b']);
});

test('a question is a "?" or a question word first', () => {
  for (const q of ['what hinge type is on this door?', 'Is the reader mounted', 'does it have a closer', 'hinges?']) assert.equal(asksAQuestion(q), true, q);
  for (const s of ['attach this to D-1-17', 'D-1-17 hinge is ok', '', 'this is the door']) assert.equal(asksAQuestion(s), false, s);
});

test('the chat runs the look before the turn and puts its note in the message', () => {
  const src = readFileSync(new URL('../src/components/SurveyAgentPanel.jsx', import.meta.url), 'utf8');
  assert.match(src, /const photoNote = await photoLookNote\(\{ files: job\.files, said: job\.said, photosOn, toolbox: turnToolbox \}\);/);
  assert.match(src, /userText: `\$\{job\.said \|\| 'Attach these files\.'\}\$\{fileNote\}\$\{photoNote\}/);
});
