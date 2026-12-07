#!/usr/bin/env node
// Watch 4 (f): replace Live with local VAD + whisper + grammar + TTS.
// Measure e2e per-turn latency on this VM. Spend $0. No OpenAI.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { createSurveyAgentToolbox } from '../../src/agent/surveyAgentTools.js';
import { runOfflineTurn } from '../../src/agent/offlineHelper.js';
import { fakeBridge } from './watch4-drawing.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const clips = JSON.parse(readFileSync(join(here, 'results/watch4-clips/clips.json'), 'utf8')).clips;
const CLI = process.env.WHISPER_CLI || '/tmp/whisper.cpp/build/bin/whisper-cli';
const MODELS = {
  tiny: '/tmp/whisper-models/ggml-tiny.bin',
  small: '/tmp/whisper-models/ggml-small.bin',
  medium: '/tmp/whisper-models/ggml-medium.bin',
};
const HINT =
  'Construction site survey. Words and item names: Cat6A, IDF, CAM-2-14, mullion, D-117, Door 4.2, 310H-R1409, VAV-12.';
const outDir = join(here, 'results/watch4-f');
mkdirSync(outDir, { recursive: true });

function readWavPcm16(path) {
  const buf = readFileSync(path);
  const rate = buf.readUInt32LE(24);
  const bits = buf.readUInt16LE(34);
  const dataStart = 44;
  const samples = [];
  if (bits === 16) {
    for (let i = dataStart; i + 1 < buf.length; i += 2) samples.push(buf.readInt16LE(i) / 32768);
  }
  return { rate, samples };
}

function energyVadMs(samples, rate) {
  const frame = Math.round(rate * 0.02);
  const thresh = 0.02;
  let lastSpeech = 0;
  let firstSpeech = null;
  for (let i = 0; i < samples.length; i += frame) {
    let sum = 0;
    const n = Math.min(frame, samples.length - i);
    for (let j = 0; j < n; j += 1) sum += samples[i + j] * samples[i + j];
    const rms = Math.sqrt(sum / n);
    if (rms >= thresh) {
      if (firstSpeech == null) firstSpeech = i;
      lastSpeech = i + n;
    }
  }
  const hang = Math.round(rate * 0.4);
  const end = Math.min(samples.length, lastSpeech + hang);
  return {
    speech_start_ms: firstSpeech == null ? null : Math.round((firstSpeech / rate) * 1000),
    speech_end_ms: Math.round((end / rate) * 1000),
    hangover_ms: 400,
    compute_ms: 0,
  };
}

function whisper(model, wav) {
  const env = { ...process.env, LD_LIBRARY_PATH: `/tmp/whisper.cpp/build/bin:${process.env.LD_LIBRARY_PATH || ''}` };
  const t0 = performance.now();
  const proc = spawnSync(
    CLI,
    ['-m', MODELS[model], '-f', wav, '-l', 'en', '-nt', '-np', '-t', '4', '--prompt', HINT],
    { encoding: 'utf8', env, timeout: 120000 },
  );
  const ms = Math.round(performance.now() - t0);
  const lines = String(proc.stdout || '').split('\n').map((s) => s.trim()).filter(Boolean);
  return { ms, text: lines.at(-1) || '', status: proc.status };
}

function tts(text) {
  const wav = join(outDir, 'tts.wav');
  const t0 = performance.now();
  const proc = spawnSync('/usr/bin/espeak-ng', ['-v', 'en', '-s', '160', '-w', wav, String(text || '')], {
    encoding: 'utf8',
  });
  return {
    ms: Math.round(performance.now() - t0),
    status: proc.status,
    error: proc.error ? String(proc.error.message || proc.error) : null,
    chars: String(text || '').length,
  };
}

const TURN_CLIPS = clips.filter((c) => ['c03', 'c04', 'c07', 'c10'].includes(c.id));
const bridge = fakeBridge();
const toolbox = createSurveyAgentToolbox({ getBridge: () => bridge, undoLastTurn: () => bridge._undo() });

const turns = [];
for (const clip of TURN_CLIPS) {
  const pcm = readWavPcm16(clip.wav);
  const tVad0 = performance.now();
  const vad = energyVadMs(pcm.samples, pcm.rate);
  vad.compute_ms = Math.round(performance.now() - tVad0);

  const sttTiny = whisper('tiny', clip.wav);
  const sttMed = whisper('medium', clip.wav);
  async function grammarOf(text) {
    const tG0 = performance.now();
    const offline = await runOfflineTurn({ text, toolbox, bridge });
    return {
      ms: Math.round(performance.now() - tG0),
      path: offline ? (offline.calls?.length ? 'grammar' : 'ask') : 'leftover',
      reply: String(offline?.reply || 'I did not change anything.').slice(0, 120),
    };
  }
  const gTiny = await grammarOf(sttTiny.text || clip.gold);
  const gMed = await grammarOf(sttMed.text || clip.gold);
  const gGold = await grammarOf(clip.gold);
  const speakTiny = tts(gTiny.reply);
  const speakMed = tts(gMed.reply);
  const hang = vad.hangover_ms;
  turns.push({
    id: clip.id,
    audio_ms: Math.round(clip.sec * 1000),
    gold: clip.gold,
    vad,
    stt_tiny: sttTiny,
    stt_medium: sttMed,
    grammar_tiny: gTiny,
    grammar_medium: gMed,
    grammar_gold: gGold,
    tts_tiny: speakTiny,
    tts_medium: speakMed,
    e2e_tiny_ms: hang + vad.compute_ms + sttTiny.ms + gTiny.ms + speakTiny.ms,
    e2e_medium_ms: hang + vad.compute_ms + sttMed.ms + gMed.ms + speakMed.ms,
  });
}

const one = clips.find((c) => c.id === 'c03');
const sttCompare = {};
for (const model of ['tiny', 'small', 'medium']) {
  sttCompare[model] = whisper(model, one.wav);
}

const mean = (xs) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  live_documented: {
    model: 'gpt-realtime-2.1-mini + gpt-4o-mini-transcribe',
    connect_timeout_ms: 20000,
    settle_timeout_ms: 15000,
    hold_usd: 1.5,
    hold_min: 15,
    turn_detection: 'semantic_vad eagerness=high interrupt_response=true',
    barge_in: true,
    duplex: true,
    claim_check: false,
    measured_turn_ms_this_vm: null,
    note: 'No OpenAI key — Live turn latency not measured here. Client gives up connect at 20 s. Semantic VAD runs on the socket so first audio can be sub-second; we cannot prove it without a key.',
  },
  local_pipeline: 'energy VAD (400 ms hangover) → whisper.cpp → planOfflineTurn/runOfflineTurn → espeak (device TTS stand-in for speechSynthesis)',
  stt_c03_ms: Object.fromEntries(Object.entries(sttCompare).map(([k, v]) => [k, v.ms])),
  hangover_ms: 400,
  mean_e2e_tiny_ms: mean(turns.map((t) => t.e2e_tiny_ms)),
  mean_e2e_medium_ms: mean(turns.map((t) => t.e2e_medium_ms)),
  mean_stt_tiny_ms: mean(turns.map((t) => t.stt_tiny.ms)),
  mean_stt_medium_ms: mean(turns.map((t) => t.stt_medium.ms)),
  mean_grammar_ms: mean(turns.map((t) => t.grammar_tiny.ms)),
  mean_tts_ms: mean(turns.map((t) => t.tts_tiny.ms)),
  mean_vad_compute_ms: mean(turns.map((t) => t.vad.compute_ms)),
  turns,
  lose: [
    'True duplex: hear the agent while still talking',
    'Barge-in that cancels a spoken reply mid-sentence (Live interrupt_response)',
    'Semantic VAD (OpenAI turn_detection) — local is energy + 400 ms hangover',
    'Live chat transcript from gpt-4o-mini-transcribe on the socket',
    'Model leftovers: notes, "confirm…", implied yes, still wait for a leftover turn (or stay leftover)',
    'WebRTC round-trip polish / server-side voice',
  ],
  keep: [
    'Hold-to-talk already in product (clip Talk)',
    'On-device speech gate already in handsFreeMic.js (MAIN_GATE + bargeGate)',
    'Pocket / speechSynthesis already the Speak fallback',
    '$1.50 Live hold gone; typical mix drops $6.00 / user',
  ],
};

writeFileSync(join(here, 'results/watch4-f-live-swap.json'), JSON.stringify(payload, null, 2));
const md = [
  '# Watch 4 (f) — Live → local VAD + whisper + grammar + TTS',
  '',
  `${payload.when}. Spend **$0**. No OpenAI, so Live turn time is the documented client timeouts, not a measured socket.`,
  '',
  '| Stage | tiny (this VM) | medium (this VM) | Live (documented, not measured) |',
  '| --- | ---: | ---: | --- |',
  `| Energy VAD compute | ${payload.mean_vad_compute_ms} ms | ${payload.mean_vad_compute_ms} ms | semantic_vad on socket |`,
  `| 400 ms hangover | 400 | 400 | included in semantic_vad |`,
  `| whisper.cpp + Survey hint | **${payload.mean_stt_tiny_ms} ms** | **${payload.mean_stt_medium_ms} ms** | gpt-4o-mini-transcribe nested |`,
  `| Grammar | ${payload.mean_grammar_ms} ms | ~same | gpt-realtime-2.1-mini tools |`,
  `| espeak-ng TTS | **${payload.mean_tts_ms} ms** | ~same | realtime audio out |`,
  `| **E2E after speech-end** | **${payload.mean_e2e_tiny_ms} ms** | **${payload.mean_e2e_medium_ms} ms** | connect timeout 20 s; first token unmeasured |`,
  '',
  `c03 STT only: tiny ${sttCompare.tiny.ms} ms, small ${sttCompare.small.ms} ms, medium ${sttCompare.medium.ms} ms.`,
  '',
  '| Clip | Audio | tiny STT | tiny path | tiny E2E | medium STT | medium path | medium E2E | gold path |',
  '| --- | ---: | ---: | --- | ---: | ---: | --- | ---: | --- |',
];
for (const t of turns) {
  md.push(`| ${t.id} | ${t.audio_ms} | ${t.stt_tiny.ms} | ${t.grammar_tiny.path} | **${t.e2e_tiny_ms}** | ${t.stt_medium.ms} | ${t.grammar_medium.path} | **${t.e2e_medium_ms}** | ${t.grammar_gold.path} |`);
}
md.push('');
md.push('### What the user loses vs Live');
for (const x of payload.lose) md.push(`- ${x}`);
md.push('');
md.push('### What already exists');
for (const x of payload.keep) md.push(`- ${x}`);
md.push('');
md.push('Design: reuse `handsFreeMic.js` gate as VAD → whisper.cpp (tiny for talk, medium offline) → `runOfflineTurn` → Pocket/`speechSynthesis`. Leftover sentences stay leftover or wait for a tiny leftover model. Live is never a fallback (#2157). Comment on #2195.');
writeFileSync(join(here, 'results/watch4-f-live-swap.md'), md.join('\n'));
console.log(`tiny e2e ${payload.mean_e2e_tiny_ms} medium e2e ${payload.mean_e2e_medium_ms} tts ${payload.mean_tts_ms}`);
for (const t of turns) {
  console.log(t.id, 'tiny', t.e2e_tiny_ms, t.grammar_tiny.path, t.stt_tiny.text.slice(0, 50), '| med', t.e2e_medium_ms, t.grammar_medium.path, t.stt_medium.text.slice(0, 50));
}
