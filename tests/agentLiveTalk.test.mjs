// Live talk (Nightly flag survey-agent-live): the session's settings, its
// cost on the credit cap, and the app side running the Survey tools on what
// the realtime model asks for, with the words and changes coming back as one
// chat entry and the session settled when it stops.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SURVEY_AGENT_LIVE_DEFAULT,
  SURVEY_AGENT_LIVE_HOLD_MICROS,
  addLiveUsage,
  cleanLiveUsage,
  emptyLiveUsage,
  liveHoldMicros,
  livePricesFor,
  surveyAgentLiveCostMicros,
  surveyAgentLiveSessionBody,
  surveyAgentLiveTools,
} from '../supabase/functions/_shared/surveyAgentLive.js';
import { buildSurveyAgentTools } from '../supabase/functions/_shared/surveyAgentSpec.js';
import { createLiveTalk } from '../src/agent/liveTalk.js';

test('the session takes turns by meaning, answers soon after a finished thought, speaks in marin and carries every Survey tool', () => {
  const chatTools = buildSurveyAgentTools(['Yes', 'No', 'N/A']);
  const body = surveyAgentLiveSessionBody({ tools: chatTools });
  assert.equal(body.session.type, 'realtime');
  assert.equal(body.session.model, 'gpt-realtime-2.1-mini');
  assert.equal(body.session.audio.output.voice, 'marin');
  assert.deepEqual(body.session.audio.input.turn_detection, { type: 'semantic_vad', eagerness: 'high', create_response: true, interrupt_response: true });
  assert.equal(body.session.tools.length, chatTools.length);
  for (const t of body.session.tools) {
    assert.equal(t.type, 'function');
    assert.ok(t.name && t.parameters, t.name);
    assert.equal(t.function, undefined);
  }
  assert.match(body.session.instructions, /Survey agent/);
  assert.match(body.session.instructions, /live voice conversation/);
  assert.equal(body.expires_after.anchor, 'created_at');
});

test('Spanish sessions transcribe in Spanish', () => {
  const body = surveyAgentLiveSessionBody({ lang: 'es', tools: [] });
  assert.equal(body.session.audio.input.transcription.language, 'es');
});

test('tools in the chat shape become the realtime shape', () => {
  const out = surveyAgentLiveTools([{ type: 'function', function: { name: 'set_answers', description: 'd', parameters: { type: 'object', properties: {} } } }, { type: 'other' }]);
  assert.deepEqual(out, [{ type: 'function', name: 'set_answers', description: 'd', parameters: { type: 'object', properties: {} } }]);
});

test('a session costs its tokens, with cached input at the cached rate', () => {
  let usage = emptyLiveUsage();
  usage = addLiveUsage(usage, {
    input_tokens: 3000, output_tokens: 400,
    input_token_details: { audio_tokens: 1000, text_tokens: 2000, cached_tokens: 1500, cached_tokens_details: { audio_tokens: 500, text_tokens: 1000 } },
    output_token_details: { audio_tokens: 300, text_tokens: 100 },
  });
  usage = addLiveUsage(usage, { input_tokens: 50, output_tokens: 10 }, 'transcribe');
  const p = SURVEY_AGENT_LIVE_DEFAULT.prices;
  const expected = Math.ceil(500 * p.audioIn + 500 * p.audioCached + 1000 * p.textIn + 1000 * p.textCached + 300 * p.audioOut + 100 * p.textOut + 50 * p.transcribeIn + 10 * p.transcribeOut);
  assert.equal(surveyAgentLiveCostMicros(usage), expected);
  assert.equal(usage.responses, 1);
});

test('a usage with totals only is counted at the dearer audio rates', () => {
  const usage = addLiveUsage(emptyLiveUsage(), { input_tokens: 1000, output_tokens: 100 });
  assert.equal(usage.audioIn, 1000);
  assert.equal(usage.audioOut, 100);
});

test('a dearer model is priced and held as the full model, never below', () => {
  assert.equal(livePricesFor('gpt-realtime-2.1-mini'), SURVEY_AGENT_LIVE_DEFAULT.prices);
  assert.ok(livePricesFor('gpt-realtime-2.1').audioOut > SURVEY_AGENT_LIVE_DEFAULT.prices.audioOut);
  assert.ok(livePricesFor('something-new').audioOut > SURVEY_AGENT_LIVE_DEFAULT.prices.audioOut);
  assert.equal(liveHoldMicros('gpt-realtime-2.1-mini'), SURVEY_AGENT_LIVE_HOLD_MICROS);
  assert.ok(liveHoldMicros('gpt-realtime-2.1') > SURVEY_AGENT_LIVE_HOLD_MICROS);
});

test('a usage report from the app keeps only known whole counts', () => {
  assert.deepEqual(cleanLiveUsage({ audioIn: 12.7, evil: 5, textOut: -3, audioOut: 'x' }), { ...emptyLiveUsage(), audioIn: 12 });
  assert.deepEqual(cleanLiveUsage(null), emptyLiveUsage());
});

// A fake data channel and toolbox: the model's events go in, what the app
// sends back comes out.
function fakeLive({ tools = {} } = {}) {
  const sent = [];
  const calls = [];
  const events = [];
  const channel = { readyState: 'open', send: (raw) => sent.push(JSON.parse(raw)), onmessage: null };
  let closed = 0;
  const mic = { getTracks: () => [{ stop() {} }] };
  const live = createLiveTalk({
    call: async (body) => {
      calls.push(body);
      if (body.action === 'live') return { key: 'ek_test', calls_url: 'https://example.test/calls', live_id: '00000000-0000-4000-8000-000000000001', max_seconds: 900 };
      return { ok: true };
    },
    makeToolbox: () => ({
      run: async (name, args) => (tools[name] ? tools[name](args) : { content: `{"ok":true,"tool":"${name}"}` }),
    }),
    onEvent: (e) => events.push(e),
    open: async () => mic,
    connect: async () => ({ channel, close: () => { closed += 1; } }),
    setTimer: () => 1,
    clearTimer: () => {},
  });
  const emit = async (event) => {
    channel.onmessage({ data: JSON.stringify(event) });
    await new Promise((r) => setTimeout(r, 0));
  };
  return { live, sent, calls, events, emit, closed: () => closed };
}

test('starting asks the server for a session and sends the survey context up front', async () => {
  const f = fakeLive({ tools: { get_survey_context: () => ({ content: '{"template":"Doors"}' }) } });
  await f.live.start({ answer_values: ['Yes', 'No'] });
  assert.equal(f.live.state, 'on');
  assert.deepEqual(f.calls[0], { action: 'live', answer_values: ['Yes', 'No'] });
  assert.equal(f.sent[0].type, 'conversation.item.create');
  assert.equal(f.sent[0].item.role, 'system');
  assert.match(f.sent[0].item.content[0].text, /Doors/);
});

test('a tool call runs on the document, its result goes back, and the reply carries the change', async () => {
  const change = { type: 'answer', itemId: 'm1', label: 'Power at door: Yes' };
  const f = fakeLive({ tools: { set_answers: (args) => ({ content: '{"ok":true}', change: { ...change, args } }) } });
  await f.live.start({});
  await f.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Door 117 has power', usage: { input_tokens: 20, output_tokens: 5 } });
  await f.emit({ type: 'response.done', response: { status: 'completed', output: [{ type: 'function_call', name: 'set_answers', call_id: 'c1', arguments: '{"item_id":"m1"}' }], usage: { input_tokens: 100, output_tokens: 10 } } });
  const output = f.sent.find((e) => e.item?.type === 'function_call_output');
  assert.deepEqual(output.item, { type: 'function_call_output', call_id: 'c1', output: '{"ok":true}' });
  assert.equal(f.sent.at(-1).type, 'response.create');
  await f.emit({ type: 'response.output_audio_transcript.done', transcript: 'Marked power at door 117.' });
  await f.emit({ type: 'response.done', response: { status: 'completed', output: [{ type: 'message' }], usage: { input_tokens: 120, output_tokens: 30 } } });
  const heard = f.events.find((e) => e.type === 'heard');
  assert.equal(heard.text, 'Door 117 has power');
  const reply = f.events.find((e) => e.type === 'reply');
  assert.equal(reply.text, 'Marked power at door 117.');
  assert.equal(reply.changes.length, 1);
  assert.deepEqual(reply.changes[0].args, { item_id: 'm1' });
});

test('a tool error goes back to the model as an error', async () => {
  const f = fakeLive({ tools: { set_answers: () => ({ content: 'No item named D-9.', isError: true }) } });
  await f.live.start({});
  await f.emit({ type: 'response.done', response: { status: 'completed', output: [{ type: 'function_call', name: 'set_answers', call_id: 'c2', arguments: '{}' }] } });
  assert.equal(f.sent.find((e) => e.item?.type === 'function_call_output').item.output, 'Error: No item named D-9.');
});

test('stopping hangs up and settles the session with its token use, once', async () => {
  const f = fakeLive();
  await f.live.start({});
  await f.emit({ type: 'response.done', response: { status: 'completed', output: [], usage: { input_tokens: 100, output_tokens: 10 } } });
  await Promise.all([f.live.stop(), f.live.stop()]);
  const ends = f.calls.filter((c) => c.action === 'live_end');
  assert.equal(ends.length, 1);
  assert.equal(ends[0].live_id, '00000000-0000-4000-8000-000000000001');
  assert.equal(ends[0].usage.audioIn, 100);
  assert.equal(f.live.state, 'off');
  assert.equal(f.closed(), 1);
});

test('a refused mic asks the server for nothing', async () => {
  const calls = [];
  const events = [];
  const live = createLiveTalk({
    call: async (b) => { calls.push(b); return {}; },
    makeToolbox: () => ({ run: async () => ({ content: '' }) }),
    onEvent: (e) => events.push(e),
    open: async () => { throw Object.assign(new Error('Permission denied'), { code: 'mic_denied' }); },
  });
  await live.start({});
  assert.equal(calls.length, 0);
  assert.equal(live.state, 'off');
  assert.equal(events.find((e) => e.type === 'error').code, 'mic_denied');
});

test('a server refusal (credit used up) shows its words and leaves nothing open', async () => {
  const events = [];
  let stopped = 0;
  const live = createLiveTalk({
    call: async (b) => { if (b.action === 'live') throw Object.assign(new Error('The Survey agent used up this month\'s AI allowance.'), { code: 'credit_used_up' }); return {}; },
    makeToolbox: () => ({ run: async () => ({ content: '' }) }),
    onEvent: (e) => events.push(e),
    open: async () => ({ getTracks: () => [{ stop() { stopped += 1; } }] }),
  });
  await live.start({});
  assert.equal(live.state, 'off');
  assert.equal(stopped, 1);
  const err = events.find((e) => e.type === 'error');
  assert.equal(err.code, 'credit_used_up');
  assert.match(err.message, /allowance/);
});
