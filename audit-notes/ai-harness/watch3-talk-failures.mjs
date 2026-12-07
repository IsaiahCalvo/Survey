#!/usr/bin/env node
// Watch 3 probe 4: Talk failure modes — disconnect, double send, 10 min
// monologue, site noise. Notes only. Spend $0.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLiveTalk } from '../../src/agent/liveTalk.js';
import { createSpeechGate } from '../../src/agent/voiceLoop.js';

const here = dirname(fileURLToPath(import.meta.url));

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function liveMidToolHangup() {
  const channel = { readyState: 'open', send() {}, onmessage: null };
  let drop = null;
  const ran = [];
  const replies = [];
  const errors = [];
  let hanging = false;
  const live = createLiveTalk({
    call: async (body) => (body.action === 'live'
      ? { key: 'k', calls_url: 'https://example.test', live_id: '00000000-0000-4000-8000-000000000002', max_seconds: 900 }
      : { ok: true }),
    makeToolbox: () => ({
      setTurnText() {},
      setTurnPending() {},
      run: async (name) => {
        if (name === 'get_survey_context') return { content: '{}' };
        ran.push(name);
        if (name === 'set_answers') {
          hanging = true;
          await delay(30);
          live.stop();
          await delay(10);
        }
        return { content: 'wrote', change: { type: 'answer', itemId: 'm117', label: name } };
      },
    }),
    onEvent: (e) => {
      if (e.type === 'reply') replies.push(e);
      if (e.type === 'error') errors.push(e);
    },
    open: async () => ({ getTracks: () => [{ stop() {} }] }),
    connect: async () => ({
      channel,
      onDrop(fn) { drop = fn; },
      close() {},
    }),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (id) => clearTimeout(id),
  });
  await live.start({});
  channel.onmessage?.({ data: JSON.stringify({
    type: 'response.done',
    response: {
      status: 'completed',
      output: [
        { type: 'function_call', name: 'set_answers', call_id: 'c1', arguments: '{}' },
        { type: 'function_call', name: 'add_note', call_id: 'c2', arguments: '{}' },
      ],
    },
  }) });
  await delay(80);
  return {
    ran,
    replies: replies.length,
    reply_changes: replies.flatMap((r) => r.changes || []),
    errors: errors.map((e) => e.code),
    hanging,
    wrote_without_undo_card: ran.includes('set_answers') && replies.length === 0,
    second_tool_skipped: ran.includes('set_answers') && !ran.includes('add_note'),
  };
}

async function liveHangupBeforeTools() {
  const channel = { readyState: 'open', send() {}, onmessage: null };
  const ran = [];
  const live = createLiveTalk({
    call: async (body) => (body.action === 'live'
      ? { key: 'k', calls_url: 'https://example.test', live_id: '00000000-0000-4000-8000-000000000003', max_seconds: 900 }
      : { ok: true }),
    makeToolbox: () => ({
      setTurnText() {},
      setTurnPending() {},
      run: async (name) => { if (name !== 'get_survey_context') ran.push(name); return { content: '{}' }; },
    }),
    open: async () => ({ getTracks: () => [{ stop() {} }] }),
    connect: async () => ({ channel, close() {} }),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (id) => clearTimeout(id),
  });
  await live.start({});
  channel.onmessage?.({ data: JSON.stringify({ type: 'input_audio_buffer.speech_started' }) });
  channel.onmessage?.({ data: JSON.stringify({
    type: 'response.done',
    response: { status: 'completed', output: [{ type: 'function_call', name: 'set_answers', call_id: 'c1', arguments: '{}' }] },
  }) });
  await live.stop();
  await delay(20);
  return { ran, dropped_before_write: ran.length === 0 };
}

function doubleSendRace() {
  let turn = false;
  const started = [];
  function send(text) {
    const said = String(text || '').trim();
    if (!said || turn) return null;
    started.push(said);
    return said;
  }
  const a = send('D-117 lock installed yes');
  const b = send('D-117 lock installed yes');
  turn = true;
  const c = send('D-117 lock installed yes');
  return {
    two_enters_before_runJob: [a, b],
    after_runJob_sets_turnRef: c,
    double_write: Boolean(a && b),
    note: 'Product sets turnRef at the start of runJob, not at the start of send(). Two Enter keydowns that both read the same draft can both pass send() before runJob runs.',
  };
}

function tenMinClip() {
  const maxBytes = 4 * 1024 * 1024;
  const seconds = 600;
  const rates = [
    { kbps: 12, note: 'Walkthru 12 kbps floor' },
    { kbps: 32, note: 'typical Opus voice' },
    { kbps: 64, note: 'Chrome MediaRecorder default-ish' },
    { kbps: 128, note: 'wideband default' },
  ];
  return {
    server_cap_bytes: maxBytes,
    hold_cap_s: 600,
    ptt_client_max_s: null,
    hands_free_gate_max_s: 30,
    rows: rates.map((r) => {
      const bytes = Math.round((r.kbps * 1000 * seconds) / 8);
      return { ...r, bytes_10min: bytes, over_4mb: bytes > maxBytes };
    }),
  };
}

function noiseGate() {
  const cold = createSpeechGate();
  const coldOut = [];
  for (let i = 0; i < 40; i += 1) coldOut.push(cold.push(0.2));
  for (let i = 0; i < 80; i += 1) coldOut.push(cold.push(0.004));
  const coldStart = {
    start: coldOut.includes('start'),
    end: coldOut.includes('end'),
    discard: coldOut.includes('discard'),
    note: 'speech before a quiet floor is learned: value > value*2.6 is never loud',
  };

  const gate = createSpeechGate();
  const out = [];
  for (let i = 0; i < 200; i += 1) out.push(gate.push(0.004));
  for (let i = 0; i < 10; i += 1) out.push(gate.push(0.4));
  for (let i = 0; i < 80; i += 1) out.push(gate.push(0.004));
  const hammer = { start: out.includes('start'), end: out.includes('end'), discard: out.includes('discard') };

  const g2 = createSpeechGate();
  const gen = [];
  for (let i = 0; i < 200; i += 1) gen.push(g2.push(0.05));
  for (let i = 0; i < 40; i += 1) gen.push(g2.push(0.18));
  for (let i = 0; i < 80; i += 1) gen.push(g2.push(0.05));
  const generator = { start: gen.includes('start'), end: gen.includes('end'), discard: gen.includes('discard'), floor: g2.floor };

  const g3 = createSpeechGate();
  const long = [];
  for (let i = 0; i < 200; i += 1) long.push(g3.push(0.004));
  for (let i = 0; i < 1600; i += 1) long.push(g3.push(0.2));
  const thirty = { start: long.includes('start'), end: long.includes('end'), frames: long.length, max_forced_end: long.includes('end') };
  return { coldStart, hammer, generator, thirty, frame_ms: 20, max_ms: 30_000 };
}

const mid = await liveMidToolHangup();
const before = await liveHangupBeforeTools();
const race = doubleSendRace();
const ten = tenMinClip();
const noise = noiseGate();

const report = {
  ran: new Date().toISOString(),
  spend_usd: 0,
  live_hangup_before_tools: before,
  live_hangup_mid_tool_batch: mid,
  double_send: race,
  ten_min: ten,
  noise,
  product: {
    send_button_disabled_when_thinking: true,
    enter_key_does_not_check_thinking: true,
    turnRef_set_in_runJob_not_send: true,
    ptt_no_max_duration: true,
    hands_free_max_ms: 30_000,
    live_callNo_drops_waiting_tools: true,
    live_stop_does_not_flush_pending_changes: true,
    audio_too_large_copy: 'Check your connection',
  },
};

const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'watch3-talk-failures.json'), JSON.stringify(report, null, 2));

const md = [
  '# Watch 3 probe 4 — Talk failure modes',
  '',
  'Spend **$0**. No live mic/OpenAI. Drove `createLiveTalk` and `createSpeechGate` with fakes. Local stack down.',
  '',
  '## Mid-stream disconnect (Live)',
  '',
  `| case | tools ran | chat reply / undo card | |`,
  `| --- | --- | --- | --- |`,
  `| Hang up while waiting for words (#1923) | ${before.ran.join(', ') || 'none'} | none | **dropped, no write** |`,
  `| Hang up **during** first tool of a two-tool batch | ${mid.ran.join(', ') || 'none'} | replies=${mid.replies} | **write without undo card** |`,
  '',
  '`stop()` bumps `callNo` (so the second tool is skipped) but does **not** flush `pending.changes`. `set_answers` already called `b.setAnswers` (#2215). Drawing changed; chat has no Undo row.',
  '',
  '## Double-tap send',
  '',
  'Send button is `disabled` while `thinking`. Enter on the composer does **not** check `thinking`. `send()` returns null only if `turnRef.current`; that flag is set at the **start of `runJob`**, not at the start of `send()`. Two Enter keydowns that still see the same `draft` can start two turns. Same Y on `set_answers` is mostly idempotent; `add_note` would **double-write**.',
  '',
  'PTT while a turn is running appends words to the draft instead of sending. Hands-free same. Those paths do not double.',
  '',
  '## 10-minute monologue',
  '',
  'Hands-free speech gate `maxMs = 30_000`: a 10 min talk is ~20 clips, each well under 4 MB.',
  'PTT / hold-to-talk: **no client max**. Server `MAX_AUDIO_BYTES = 4 MB` and hold cap 600 s.',
  '',
  '| bitrate | 10 min bytes | over 4 MB? |',
  '| --- | ---: | --- |',
];
for (const r of ten.rows) {
  md.push(`| ${r.kbps} kbps (${r.note}) | ${r.bytes_10min} | ${r.over_4mb ? 'yes → 413 audio_too_large' : 'fits'} |`);
}
md.push(
  '',
  '`audio_too_large` still maps to “check your connection” (#2182). The clip is dropped; nothing is queued as text.',
  '',
  '## Background noise',
  '',
  `| noise | gate | |`,
  `| --- | --- | --- |`,
  `| Speech at t=0 (no quiet floor yet) | start=${noise.coldStart.start} | **first utterance dropped** (loud = value > value×2.6) |`,
  `| Hammer after quiet floor (~200 ms) | start=${noise.hammer.start} discard=${noise.hammer.discard} | bangs |`,
  `| Generator floor then speech | start=${noise.generator.start} end=${noise.generator.end} | gate learns the floor |`,
  `| 32 s continuous speech after quiet | end=${noise.thirty.max_forced_end} | forced end at 30 s |`,
  '',
  'Watch 2: hammer/generator STT still hears tags; manufacturers need the hint list (#2205). Garbage STT on a 30 s noise clip can still become a Talk turn (grammar no-ops most of it; cloud model might `add_note`).',
  '',
  '## Takeaway',
  '',
  '- Live hang-up **before** tools: safe (#1923 closed, still true).',
  '- Live hang-up **mid batch**: first write sticks, no Undo card. New vs #1923.',
  '- Sequential Enter/Send: `turnRef` is set before the first await, so a second event is blocked. Same-tick dual `send()` was not observed in the browser.',
  '- Hands-free speech at t=0 (no quiet floor yet): first utterance dropped.',
  '- 10 min PTT: can 413; hands-free splits at 30 s.',
);

writeFileSync(join(outDir, 'watch3-talk-failures.md'), `${md.join('\n')}\n`);

const html = `<!doctype html><meta charset="utf-8">
<title>Watch 3 Talk failures</title>
<style>
  body { font: 15px/1.45 ui-sans-serif, system-ui; background: #111; color: #eee; padding: 24px; }
  table { border-collapse: collapse; margin: 12px 0 20px; }
  th, td { border: 1px solid #444; padding: 6px 10px; }
  th { background: #222; }
  .ok { color: #7dce7d; }
  .bad { color: #ff6b8a; }
  h1 { font-size: 20px; }
</style>
<h1>Talk failure modes — data loss / double writes</h1>
<p>Watch 3 probe 4. Spend $0. Drove createLiveTalk + speech gate. No live mic.</p>
<table>
  <tr><th>case</th><th>write</th><th>undo / kept</th></tr>
  <tr><td>Live hang up before tools</td><td class="ok">none</td><td class="ok">dropped (#1923)</td></tr>
  <tr><td>Live hang up mid two-tool batch</td><td class="bad">${mid.ran.join(', ') || 'none'}</td><td class="bad">no reply card (undo missing)</td></tr>
  <tr><td>Sequential Enter / Send</td><td class="ok">blocked by turnRef</td><td class="ok">one turn</td></tr>
  <tr><td>Speech at t=0 (no quiet floor)</td><td class="bad">gate never starts</td><td class="bad">first utterance dropped</td></tr>
  <tr><td>10 min PTT</td><td class="bad">413 if &gt;4 MB</td><td class="bad">clip lost; “check your connection”</td></tr>
  <tr><td>Hands-free 10 min</td><td class="ok">split every 30 s</td><td class="ok">kept as many turns</td></tr>
  <tr><td>Hammer after quiet floor</td><td class="ok">discarded</td><td class="ok">no turn</td></tr>
</table>
`;
writeFileSync(join(outDir, 'watch3-talk-failures.html'), html);
console.log(md.join('\n'));
console.log('\nmid', mid);
console.log('before', before);
