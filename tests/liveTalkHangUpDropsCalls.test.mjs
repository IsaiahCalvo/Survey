// #1923: a tool call that is still waiting for the person's words when they
// hang up must not run. Nothing has changed yet, so it is dropped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveTalk } from '../src/agent/liveTalk.js';

function liveRig() {
  const channel = { readyState: 'open', send() {}, onmessage: null };
  const timers = [];
  const ran = [];
  const live = createLiveTalk({
    call: async (body) => (body.action === 'live'
      ? { key: 'k', calls_url: 'https://example.test', live_id: '00000000-0000-4000-8000-000000000001', max_seconds: 900 }
      : { ok: true }),
    makeToolbox: () => ({
      setTurnText() {},
      setTurnPending() {},
      run: async (name) => { if (name !== 'get_survey_context') ran.push(name); return { content: '{}' }; },
    }),
    open: async () => ({ getTracks: () => [{ stop() {} }] }),
    connect: async () => ({ channel, close() {} }),
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimer: () => {},
  });
  const emit = async (event) => {
    channel.onmessage?.({ data: JSON.stringify(event) });
    await new Promise((r) => setTimeout(r, 0));
  };
  return { live, emit, ran, timers };
}

const setAnswers = { type: 'response.done', response: { status: 'completed', output: [{ type: 'function_call', name: 'set_answers', call_id: 'c1', arguments: '{}' }] } };

test('#1923: hanging up while a tool call waits for the words drops the call', async () => {
  const r = liveRig();
  await r.live.start({});
  await r.emit({ type: 'input_audio_buffer.speech_started' });
  await r.emit(setAnswers);
  await r.live.stop();
  // The words wait would have run out by now too.
  for (const t of r.timers.splice(0)) t.fn();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(r.ran, []);
});

test('#1923: the words wait running out after hang-up still runs nothing', async () => {
  const r = liveRig();
  await r.live.start({});
  await r.emit({ type: 'input_audio_buffer.speech_started' });
  await r.emit(setAnswers);
  const wordsWait = r.timers.find((t) => t.ms === 3000);
  const stopping = r.live.stop();
  wordsWait.fn();
  await stopping;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(r.ran, []);
});

test('#1923: while the call is on, a waiting tool call still runs once the words land', async () => {
  const r = liveRig();
  await r.live.start({});
  await r.emit({ type: 'input_audio_buffer.speech_started' });
  await r.emit(setAnswers);
  await r.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'D-117 cables are pulled' });
  assert.deepEqual(r.ran, ['set_answers']);
});
