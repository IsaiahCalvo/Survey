// Tester reports, batch R (Dec 1): Grok's code review, #1910 to #1913.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLiveTalk } from '../src/agent/liveTalk.js';
import { createSurveyAgentToolbox, mayAddNamed } from '../src/agent/surveyAgentTools.js';
import { endsClickedPageHold, stillCoasting, WHEEL_COAST_GAP_MS } from '../src/sidebar/clickedPageHold.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// A live session whose timers run by hand, and a toolbox that records what
// it was told the person said.
function liveRig({ call: callImpl } = {}) {
  const channel = { readyState: 'open', send() {}, onmessage: null };
  const timers = [];
  const said = [];
  const ran = [];
  const calls = [];
  const live = createLiveTalk({
    call: async (body) => {
      calls.push(body);
      if (callImpl) return callImpl(body);
      if (body.action === 'live') return { key: 'k', calls_url: 'https://example.test', live_id: '00000000-0000-4000-8000-000000000001', max_seconds: 900 };
      return { ok: true };
    },
    makeToolbox: () => ({
      setTurnText: (t) => said.push(t),
      setTurnPending: () => said.push('<pending>'),
      run: async (name) => { if (name !== 'get_survey_context') ran.push({ name, words: said.at(-1) }); return { content: '{}' }; },
    }),
    open: async () => ({ getTracks: () => [{ stop() {} }] }),
    connect: async () => ({ channel, close() {} }),
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimer: () => {},
  });
  const emit = async (event) => {
    channel.onmessage({ data: JSON.stringify(event) });
    await new Promise((r) => setTimeout(r, 0));
  };
  return { live, emit, said, ran, calls, timers };
}

const toolCall = { type: 'response.done', response: { status: 'completed', output: [{ type: 'function_call', name: 'create_item', call_id: 'c1', arguments: '{}' }] } };

test('#1910: new speech clears the last turn\'s words before any tool runs', async () => {
  const r = liveRig();
  await r.live.start({});
  await r.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'yes' });
  await r.emit({ type: 'input_audio_buffer.speech_started' });
  assert.equal(r.said.at(-1), '<pending>');
});

test('#1910: a tool call waits for the words that arrive after it', async () => {
  const r = liveRig();
  await r.live.start({});
  await r.emit({ type: 'input_audio_buffer.speech_started' });
  const done = r.emit(toolCall);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(r.ran.length, 0, 'the tool waits for the transcript');
  await r.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'D-119 cables are pulled' });
  await done;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(r.ran, [{ name: 'create_item', words: 'D-119 cables are pulled' }]);
});

test('#1910: words that never come leave the turn unknown, not the old "yes"', async () => {
  const r = liveRig();
  await r.live.start({});
  await r.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'yes' });
  await r.emit({ type: 'input_audio_buffer.speech_started' });
  const done = r.emit(toolCall);
  await new Promise((resolve) => setTimeout(resolve, 0));
  r.timers.find((t) => t.ms === 3000).fn();
  await done;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(r.ran, [{ name: 'create_item', words: '<pending>' }]);
});

test('#1910: the toolbox refuses a new item while the words are pending', async () => {
  const box = createSurveyAgentToolbox({ getBridge: () => null });
  box.setTurnPending();
  const src = read('src/agent/surveyAgentTools.js');
  assert.match(src, /if \(turnText === TURN_PENDING\) \{\n\s*throw new ToolError\(`What was just said isn't written down yet/);
  assert.equal(typeof box.setTurnPending, 'function');
});

test('#1911: status words are not a yes to adding a tag', () => {
  for (const words of ['D-119 is ok', 'the camera at D-119 is in place', 'the lock was added on D-119', 'nothing new on D-119', 'cables were put in at D-119', 'add a photo to D-119', 'add a note on D-119', "don't add D-119", 'yeah the camera at D-119 is in place']) {
    assert.equal(mayAddNamed(words, 'D-119'), false, words);
  }
});

test('#1911: a real ask or a short yes still adds', () => {
  for (const words of ['add D-119', 'create D-119', 'Add door D-119 from the plan, the lock is installed', 'yes', 'ok', 'yeah go ahead', 'sure, D-119', 'yes add it', 'put it on the plan, D-119']) {
    assert.equal(mayAddNamed(words, 'D-119'), true, words);
  }
});

test('#1912: a failed end is tried again, so the hold is settled', async () => {
  let ends = 0;
  const r = liveRig({
    call: async (body) => {
      if (body.action === 'live') return { key: 'k', calls_url: 'https://example.test', live_id: '00000000-0000-4000-8000-000000000001', max_seconds: 900 };
      ends += 1;
      if (ends === 1) throw Object.assign(new Error('settle_failed'), { code: 'settle_failed' });
      return { ok: true, settled: true };
    },
  });
  await r.live.start({});
  const stopping = r.live.stop();
  await new Promise((resolve) => setTimeout(resolve, 0));
  r.timers.at(-1).fn();
  await stopping;
  assert.equal(ends, 2);
});

test('#1912: the server reopens a session whose settle failed and says so', () => {
  const src = read('supabase/functions/survey-agent/index.ts');
  assert.match(src, /if \(settleError\) \{[\s\S]*?\.update\(\{ ended_at: null, actual_micros: null, usage: null \}\)[\s\S]*?return json\(503, \{ error: 'settle_failed' \}\);/);
});

test('#1913: scrolling the thumbnails or a chat keeps the clicked page', () => {
  const inPanel = { closest: () => null };
  const onViewer = { closest: (sel) => (sel === '[data-mobile-pdf-surface]' ? {} : null) };
  assert.equal(endsClickedPageHold({ type: 'wheel', target: inPanel }), false);
  assert.equal(endsClickedPageHold({ type: 'touchmove', target: inPanel }), false);
  assert.equal(endsClickedPageHold({ type: 'wheel', target: onViewer }), true);
  assert.equal(endsClickedPageHold({ type: 'touchmove', target: onViewer }), true);
});

test('#1913: a trackpad still coasting from before the click keeps the clicked page', () => {
  const onViewer = { closest: () => ({}) };
  assert.equal(endsClickedPageHold({ type: 'wheel', target: onViewer }, null, { coasting: true }), false);
  const chain = { coasting: true, lastWheelAt: 1000 };
  assert.equal(stillCoasting(chain, 1000 + 20), true);
  assert.equal(stillCoasting(chain, 1000 + WHEEL_COAST_GAP_MS + 1), false);
  assert.equal(stillCoasting({ coasting: false, lastWheelAt: 1000 }, 1010), false);
  const panel = read('src/sidebar/PagesPanel.jsx');
  assert.match(panel, /coasting: Date\.now\(\) - lastWheelAt < WHEEL_COAST_GAP_MS \}/);
});
