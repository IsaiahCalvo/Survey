#!/usr/bin/env node
// Probe 21: Talk STT credit hold vs the audio OpenAI actually bills. $0.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const OPENAI_MICROS_PER_SEC = 50; // gpt-4o-mini-transcribe $0.003/min
const GROQ_MICROS_PER_SEC = 12;

function surveySeconds(durationMs, bytes) {
  return Math.min(600, Math.max(1, Number(durationMs || 0) / 1000 || bytes / 4000));
}

function walkthruHoldSeconds(durationMs, bytes) {
  const stated = durationMs && durationMs > 0 ? durationMs / 1000 : 0;
  const seconds = stated || bytes / 4000;
  return Math.max(seconds, bytes / 1500);
}

const cases = [
  { id: 'honest_15s_webm', durationMs: 15_000, bytes: 32_000, note: 'in-app recorder, ~16 kbps' },
  { id: 'honest_10min_webm', durationMs: 600_000, bytes: 1_200_000, note: '10 min hold-to-talk' },
  { id: 'omit_duration_4mb', durationMs: 0, bytes: MAX_AUDIO_BYTES, note: 'duration_ms missing; 4 MB cap' },
  { id: 'said_15s_but_4mb', durationMs: 15_000, bytes: MAX_AUDIO_BYTES, note: 'client duration 15 s, file is 4 MB (12 kbps ≈ 44 min)' },
  { id: 'said_1s_30s_clip', durationMs: 1_000, bytes: 64_000, note: 'duration_ms=1000 on a ~30 KB/s clip' },
];

const rows = cases.map((c) => {
  const survey = surveySeconds(c.durationMs, c.bytes);
  const walk = walkthruHoldSeconds(c.durationMs, c.bytes);
  const worst12k = (c.bytes * 8) / 12_000; // seconds at 12 kbps
  return {
    ...c,
    survey_hold_s: survey,
    walkthru_hold_s: Math.round(walk * 10) / 10,
    worst_12kbps_s: Math.round(worst12k),
    survey_openai_hold_usd: Number((survey * OPENAI_MICROS_PER_SEC / 1e6).toFixed(6)),
    survey_groq_hold: 'null (creditFor Groq is null, #2210)',
    openai_could_bill_s: Math.round(worst12k),
    under_hold: worst12k > survey + 1,
  };
});

const report = {
  when: new Date().toISOString(),
  spend_usd: 0,
  product: {
    formula: 'Math.min(600, Math.max(1, Number(duration_ms||0)/1000 || bytes/4000))',
    max_audio_bytes: MAX_AUDIO_BYTES,
    openai_micros_per_sec: OPENAI_MICROS_PER_SEC,
    groq_hold: null,
    client_duration: 'Date.now() - session.startedAt in SurveyMediaCapture',
    walkthru: 'holdSeconds = max(stated, blob.size/1500) — OpenAI bills what it hears',
  },
  rows,
};

const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'watch2-stt-hold.json'), JSON.stringify(report, null, 2));

const md = [
  '# Probe 21 — Talk STT credit hold vs audio OpenAI bills',
  '',
  'Spend **$0**. No live STT. Survey holds `duration_ms` (wall clock). Walkthru holds `max(stated, bytes/1500)` because OpenAI bills what it hears. Groq Talk STT hold is already **null** (#2210).',
  '',
  '| case | Survey hold | Walkthru hold | 12 kbps audio in those bytes | under-hold? |',
  '| --- | --- | --- | --- | --- |',
];
for (const r of rows) {
  md.push(`| ${r.id} | ${r.survey_hold_s}s ($${r.survey_openai_hold_usd}) | ${r.walkthru_hold_s}s | ${r.worst_12kbps_s}s | ${r.under_hold} |`);
}
md.push('');
md.push('Honest in-app webm matches. A 4 MB file with `duration_ms=15000` (or omitted) holds **15 s / 600 s**; 12 kbps in 4 MB is **~44 min**. OpenAI still transcribes the whole file.');
writeFileSync(join(outDir, 'watch2-stt-hold.md'), `${md.join('\n')}\n`);
console.log(md.join('\n'));
