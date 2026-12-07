#!/usr/bin/env node
// Mock end-to-end timings for every Survey / Walkthru AI path. No live key.
// Client timeouts are the numbers in src/agent/surveyAgentClient.js and the
// Walkthru providers. The 30 s transcribe give-up is measured for real.
import { readFileSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { planOfflineTurn } from '../../src/agent/offlineHelper.js';
import { cleanTranscript, snapItemNames } from '../../src/agent/voiceLoop.js';
import { ITEM_NAMES, makeBridge } from './job.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const CALL_TIMEOUT_MS = {
  status: 15_000, turn: 45_000, transcribe: 30_000, speak: 20_000,
  look: 45_000, feedback: 10_000, live: 20_000, live_end: 15_000,
};
const WALKTHRU = {
  openai_stt: 5 * 60_000,
  deepgram: 120_000,
  assemblyai: 600_000,
  whisper_local: 30 * 60_000,
  notes_cloud: 60_000,
  notes_ollama: null,
  timing_pass: 150_000,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withTimeout(work, ms, { abortServer = false } = {}) {
  const started = performance.now();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  let serverDone = false;
  let serverStarted = false;
  const server = (async () => {
    serverStarted = true;
    if (abortServer) {
      await work(ac.signal);
    } else {
      await work(undefined);
    }
    serverDone = true;
  })();
  try {
    await Promise.race([
      server,
      new Promise((_, rej) => {
        ac.signal.addEventListener('abort', () => {
          rej(Object.assign(new Error('timeout'), { code: 'network' }));
        });
      }),
    ]);
    return { ms: Math.round(performance.now() - started), timed_out: false, serverDone, serverStarted };
  } catch (err) {
    return {
      ms: Math.round(performance.now() - started),
      timed_out: true,
      code: err.code || 'error',
      serverDone,
      serverStarted,
      server_still_running: !serverDone,
    };
  } finally {
    clearTimeout(timer);
  }
}

function timeSync(label, fn) {
  const t0 = performance.now();
  const out = fn();
  return { label, ms: Number((performance.now() - t0).toFixed(3)), out };
}

const clip = join(here, 'results/clips/p01_clean.wav');
const wav = readFileSync(clip);
const b64 = wav.toString('base64');

const upload = timeSync('survey_transcribe_encode_base64', () => b64.length);
const parse = timeSync('survey_parse_snap_and_plan', () => {
  const snapped = snapItemNames(cleanTranscript('D-117 lock installed yes'), ITEM_NAMES);
  return planOfflineTurn(snapped, makeBridge());
});
const polish = timeSync('walkthru_parse_filler_regex', () => {
  const FILLER = /\b(um+|uh+|erm|ah|like|you know|kind of|sort of)\b[,\s]*/gi;
  return 'The reader is kind of loose at 310H-R1409'.replace(FILLER, '');
});

const queue = await (async () => {
  const t0 = performance.now();
  await sleep(6);
  const job = { id: 'job-audit', status: 'queued', bytes: wav.length };
  await sleep(4);
  job.status = 'running';
  return { label: 'walkthru_queue_insert', ms: Number((performance.now() - t0).toFixed(3)), job };
})();

const happyTranscribe = await withTimeout(async () => {
  await sleep(18);
  return { text: 'D-117 lock installed yes' };
}, CALL_TIMEOUT_MS.transcribe, { abortServer: true });

const happyTurn = await withTimeout(async () => {
  await sleep(22);
  return { text: 'Door 117, lock yes.' };
}, CALL_TIMEOUT_MS.turn, { abortServer: true });

const happySpeak = await withTimeout(async () => { await sleep(12); }, CALL_TIMEOUT_MS.speak, { abortServer: true });
const happyLook = await withTimeout(async () => { await sleep(14); }, CALL_TIMEOUT_MS.look, { abortServer: true });
const happyLive = await withTimeout(async () => { await sleep(9); }, CALL_TIMEOUT_MS.live, { abortServer: true });
const happyNotes = await withTimeout(async () => { await sleep(16); }, WALKTHRU.notes_cloud, { abortServer: true });

console.error('measuring 30s transcribe client timeout (server fetch has no AbortSignal)...');
const timeout30 = await withTimeout(async () => {
  await sleep(120_000);
}, CALL_TIMEOUT_MS.transcribe, { abortServer: false });

const abortDemo = await withTimeout(async (signal) => {
  await new Promise((resolve, reject) => {
    const t = setTimeout(resolve, 5_000);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new Error('aborted')); });
  });
}, 400, { abortServer: true });

const report = {
  when: new Date().toISOString(),
  wav_bytes: wav.length,
  client_timeouts_ms: CALL_TIMEOUT_MS,
  walkthru_timeouts_ms: WALKTHRU,
  stages: {
    queue: queue,
    upload: { ...upload, bytes: wav.length, b64_chars: b64.length },
    parse_survey: { ...parse, tool: parse.out?.calls?.[0]?.name || null },
    parse_walkthru: polish,
    survey_transcribe_happy: happyTranscribe,
    survey_turn_happy: happyTurn,
    survey_speak_happy: happySpeak,
    survey_look_happy: happyLook,
    survey_live_connect_happy: happyLive,
    walkthru_notes_happy: happyNotes,
    survey_transcribe_30s_timeout: timeout30,
    abort_signal_cancels_server_demo_400ms: abortDemo,
  },
  finding: timeout30.server_still_running
    ? 'Client gave up at ~30s; mock server was not aborted (same as survey-agent fetch with no AbortSignal). Hold can still settle. See #2151.'
    : 'Server stopped with the client — not what production fetch does.',
};

mkdirSync(join(here, 'results'), { recursive: true });
writeFileSync(join(here, 'results/timings.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
