// #2235: hanging up Live talk after a tool already wrote: the change stays on
// the drawing, so it must reach the chat, with its Undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveTalk } from '../src/agent/liveTalk.js';

function liveRig(run) {
  const channel = { readyState: 'open', send() {}, onmessage: null };
  const events = [];
  const live = createLiveTalk({
    call: async (body) => (body.action === 'live'
      ? { key: 'k', calls_url: 'https://example.test', live_id: '00000000-0000-4000-8000-000000000001', max_seconds: 900 }
      : { ok: true }),
    makeToolbox: () => ({ setTurnText() {}, setTurnPending() {}, run: async (name) => (name === 'get_survey_context' ? { content: '{}' } : run(name)) }),
    onEvent: (e) => events.push(e),
    open: async () => ({ getTracks: () => [{ stop() {} }] }),
    connect: async () => ({ channel, close() {} }),
    setTimer: () => 1,
    clearTimer: () => {},
  });
  const emit = async (event) => {
    channel.onmessage?.({ data: JSON.stringify(event) });
    await new Promise((r) => setTimeout(r, 0));
  };
  return { live, emit, replies: () => events.filter((e) => e.type === 'reply') };
}
const twoTools = {
  type: 'response.done',
  response: {
    status: 'completed',
    output: ['set_answers', 'add_note'].map((name, i) => ({ type: 'function_call', name, call_id: `c${i}`, arguments: '{}' })),
  },
};
const change = { itemId: 'a', label: 'D-117: Lock = Y', fields: [] };

test('hang up while the first tool runs: its change is in the chat, the second tool never runs', async () => {
  const ran = [];
  let finish;
  const r = liveRig((name) => { ran.push(name); return new Promise((resolve) => { finish = () => resolve({ content: 'Set.', change }); }); });
  await r.live.start({});
  await r.emit(twoTools);
  const stopping = r.live.stop();
  finish();
  await stopping;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(ran, ['set_answers']);
  assert.deepEqual(r.replies().map((e) => e.changes), [[change]]);
});

test('hang up after the tools ran, before the spoken answer: the changes are in the chat once', async () => {
  const r = liveRig(async () => ({ content: 'Set.', change }));
  await r.live.start({});
  await r.emit(twoTools);
  assert.equal(r.replies().length, 0);
  await r.live.stop();
  await r.live.stop();
  assert.deepEqual(r.replies().map((e) => e.changes.length), [2]);
});

test('hang up with nothing changed: no empty reply', async () => {
  const r = liveRig(async () => ({ content: 'Showing D-117.' }));
  await r.live.start({});
  await r.emit(twoTools);
  await r.live.stop();
  assert.equal(r.replies().length, 0);
});
