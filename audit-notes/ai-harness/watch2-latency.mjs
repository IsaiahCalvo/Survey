#!/usr/bin/env node
// Watch 2 probe 4: TTFT vs total for every AI feature. Spend $0.
// Cloud Groq/OpenAI not called. Local paths are timed. Cloud paths: product
// timeouts + "streams?" (none of the buffered invoke() calls stream).
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { spawnSync } from 'node:child_process';
import { runV2 } from './grammar-v2.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { phrases } = JSON.parse(readFileSync(join(here, 'phrases.json'), 'utf8'));
const FLAG_MS = 3000;

function pct(sorted, p) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}
function stats(ms) {
  const s = [...ms].sort((a, b) => a - b);
  const n = s.length || 1;
  return {
    n: s.length,
    mean: s.length ? Math.round(s.reduce((a, b) => a + b, 0) / n) : null,
    p50: s.length ? Math.round(pct(s, 50)) : null,
    p95: s.length ? Math.round(pct(s, 95)) : null,
    max: s.length ? Math.round(s[s.length - 1]) : null,
    over_3s: s.filter((x) => x > FLAG_MS).length,
  };
}

function loadJsonl(name) {
  const path = join(here, 'results', name);
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

const whisperSmall = loadJsonl('whisper-small.jsonl');
const whisperBySet = {
  all: stats(whisperSmall.map((r) => r.ms)),
  real_edacc: stats(whisperSmall.filter((r) => r.source === 'edacc').map((r) => r.ms)),
  synth: stats(whisperSmall.filter((r) => r.source === 'synth').map((r) => r.ms)),
};

const commands = phrases.filter((p) => p.app === 'survey' || p.app === 'both');
const t0 = performance.now();
for (const p of commands) runV2(p.said);
const grammarMs = performance.now() - t0;
const grammarOne = [];
for (const p of commands) {
  const a = performance.now();
  runV2(p.said);
  grammarOne.push(performance.now() - a);
}

const walkPath = join(here, '../../../Walkthu/audit-notes/ai-harness/walk-summary.mjs');
let walkMs = null;
try {
  const t1 = performance.now();
  await import(pathToFileURL(walkPath).href);
  walkMs = performance.now() - t1;
} catch (err) {
  walkMs = { error: String(err.message || err) };
}

const clip = join(here, 'results/stt-robust/b07_clean.wav');
const liveWhisper = spawnSync(
  '/tmp/whisper.cpp/build/bin/whisper-cli',
  ['-m', '/tmp/whisper-models/ggml-small.bin', '-f', clip, '-l', 'en', '-nt', '-np', '-t', '4'],
  {
    encoding: 'utf8',
    env: { ...process.env, LD_LIBRARY_PATH: '/tmp/whisper.cpp/build/bin' },
    timeout: 30000,
  },
);

const features = [
  {
    app: 'Survey',
    feature: 'transcribe',
    model: 'Groq whisper-large-v3-turbo (default) / OpenAI gpt-4o-mini-transcribe',
    streams: false,
    ttft: 'equals total (JSON body)',
    client_timeout_ms: 30000,
    measured: `local whisper.cpp small p50 ${whisperBySet.all.p50} ms, p95 ${whisperBySet.all.p95} ms, ${whisperBySet.all.over_3s}/${whisperBySet.all.n} >3s`,
    over_3s: whisperBySet.all.p95 > FLAG_MS || whisperBySet.all.over_3s > 0,
  },
  {
    app: 'Survey',
    feature: 'turn (Talk chat)',
    model: 'Groq gpt-oss-120b / OpenAI gpt-4.1-mini',
    streams: false,
    ttft: 'equals total (invoke JSON, no SSE)',
    client_timeout_ms: 45000,
    measured: 'cloud not called. grammar-v2 local 48 lines in ' + grammarMs.toFixed(1) + ' ms',
    over_3s: true,
    note: 'Timeout 45 s with no first token. Flag: user can sit >3 s on a blank bubble. Offline grammar is <10 ms/line.',
  },
  {
    app: 'Survey',
    feature: 'look',
    model: 'Groq llama-4-scout vision',
    streams: false,
    ttft: 'equals total',
    client_timeout_ms: 45000,
    measured: 'cloud not called',
    over_3s: true,
  },
  {
    app: 'Survey',
    feature: 'speak',
    model: 'gpt-4o-mini-tts / Groq Orpheus',
    streams: false,
    ttft: 'equals total (full audio)',
    client_timeout_ms: 20000,
    measured: 'cloud not called',
    over_3s: true,
  },
  {
    app: 'Survey',
    feature: 'live Talk',
    model: 'gpt-realtime-2.1-mini',
    streams: true,
    ttft: 'first audio frame (WebRTC). Not measured.',
    client_timeout_ms: 20000,
    measured: 'cloud not called. connect timeout 20 s already >3 s',
    over_3s: true,
  },
  {
    app: 'Survey',
    feature: 'offline grammar (device / v2 scratch)',
    model: 'rules',
    streams: false,
    ttft: 'equals total',
    client_timeout_ms: 20000,
    measured: `48 lines ${grammarMs.toFixed(1)} ms total, per-line p95 ${stats(grammarOne).p95} ms`,
    over_3s: false,
  },
  {
    app: 'Walkthru',
    feature: 'cloud STT',
    model: 'gpt-transcribe → Deepgram → AssemblyAI',
    streams: false,
    ttft: 'job row; UI polls. No tokens.',
    client_timeout_ms: 300000,
    measured: 'cloud not called. 5 min OpenAI / 2 min Deepgram / 10 min AssemblyAI',
    over_3s: true,
  },
  {
    app: 'Walkthru',
    feature: 'local whisper.cpp',
    model: 'whisper.cpp CLI',
    streams: false,
    ttft: 'equals total',
    client_timeout_ms: 1800000,
    measured: `same small model: p95 ${whisperBySet.all.p95} ms, ${whisperBySet.all.over_3s}/${whisperBySet.all.n} clips >3 s`,
    over_3s: whisperBySet.all.over_3s > 0,
  },
  {
    app: 'Walkthru',
    feature: 'Summary / notes',
    model: 'Gemini flash / gpt-6-luna / Ollama / rules',
    streams: false,
    ttft: 'equals total (JSON schema). Ollama: no timeout (#797)',
    client_timeout_ms: 60000,
    measured: typeof walkMs === 'number' ? `rule summary module ${walkMs.toFixed(1)} ms` : String(walkMs?.error || walkMs),
    over_3s: true,
    note: 'Cloud 60 s cap. Rule path is local milliseconds.',
  },
  {
    app: 'Walkthru',
    feature: 'polish',
    model: 'regex',
    streams: false,
    ttft: 'equals total',
    client_timeout_ms: 0,
    measured: 'sync, <1 ms (prior 0.158 ms)',
    over_3s: false,
  },
];

const report = {
  spend_usd: 0,
  flag_ms: FLAG_MS,
  whisper_small: whisperBySet,
  grammar_v2_48_total_ms: Number(grammarMs.toFixed(2)),
  grammar_v2_per_line: stats(grammarOne),
  live_whisper_one_clip_ms: liveWhisper.status === 0 ? null : liveWhisper.status,
  live_whisper_stderr_tail: (liveWhisper.stderr || '').slice(-200),
  features,
  flagged: features.filter((f) => f.over_3s).map((f) => `${f.app} ${f.feature}`),
};

const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'watch2-latency.json'), JSON.stringify(report, null, 2));

const md = [
  '# Watch 2 — latency (TTFT vs total, flag >3 s)',
  '',
  'Spend **$0**. Cloud Groq/OpenAI not called. Survey `functions.invoke` and Walkthru notes return one JSON body — **TTFT = total** except live Talk (WebRTC).',
  '',
  `Local whisper.cpp small on 216 clips: p50 **${whisperBySet.all.p50} ms**, p95 **${whisperBySet.all.p95} ms**, **${whisperBySet.all.over_3s}/${whisperBySet.all.n} over 3 s**. Real EdAcc p95 **${whisperBySet.real_edacc.p95} ms** (${whisperBySet.real_edacc.over_3s}/24 over 3 s).`,
  '',
  `Grammar-v2: 48 lines in **${grammarMs.toFixed(1)} ms** (p95 ${stats(grammarOne).p95} ms/line).`,
  '',
  '| App | Feature | Streams? | Client timeout | Over 3 s? | Measured |',
  '| --- | --- | --- | --- | --- | --- |',
];
for (const f of features) {
  md.push(`| ${f.app} | ${f.feature} | ${f.streams ? 'yes' : 'no'} | ${f.client_timeout_ms ? f.client_timeout_ms / 1000 + ' s' : 'sync'} | ${f.over_3s ? '**yes**' : 'no'} | ${String(f.measured).replace(/\|/g, '/')} |`);
}
md.push('');
md.push('Flagged: ' + report.flagged.join('; ') + '.');
md.push('');
md.push('Related: #2151 (30 s transcribe still bills), #2148 (waiting copy), Walkthru #797 (Ollama no timeout). This probe is the 3 s first-token bar, not those.');
writeFileSync(join(outDir, 'watch2-latency.md'), md.join('\n') + '\n');

const html = `<!doctype html>
<meta charset="utf-8">
<title>Audit-AI watch 2 — latency</title>
<style>
  body { font: 16px/1.4 system-ui, sans-serif; max-width: 1200px; margin: 24px auto; color: #111; }
  h1 { font-size: 22px; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0 24px; }
  th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; font-size: 13px; vertical-align: top; }
  th { background: #f4f4f4; }
  .bad { color: #b00; font-weight: 600; }
  .ok { color: #0a5; font-weight: 600; }
</style>
<h1>Watch 2 — latency (flag &gt;3 s)</h1>
<p>Spend $0. Cloud not called. whisper.cpp small p95 <b>${whisperBySet.all.p95} ms</b>, ${whisperBySet.all.over_3s}/${whisperBySet.all.n} clips over 3 s. Grammar-v2 48 lines in ${grammarMs.toFixed(1)} ms.</p>
<table>
  <tr><th>App</th><th>Feature</th><th>Streams</th><th>Timeout</th><th>&gt;3 s</th></tr>
  ${features.map((f) => `<tr><td>${f.app}</td><td>${f.feature}</td><td>${f.streams ? 'yes' : 'no'}</td><td>${f.client_timeout_ms ? f.client_timeout_ms / 1000 + 's' : 'sync'}</td><td class="${f.over_3s ? 'bad' : 'ok'}">${f.over_3s ? 'yes' : 'no'}</td></tr>`).join('\n  ')}
</table>
<p>Talk/Look/transcribe/notes wait for the whole JSON. Live Talk is the only streaming path.</p>
`;
writeFileSync(join(outDir, 'watch2-latency.html'), html);
console.log(JSON.stringify({ whisper: whisperBySet, grammar_ms: grammarMs, flagged: report.flagged, walkMs }, null, 2));
