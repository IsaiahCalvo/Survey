#!/usr/bin/env node
// Watch 4: whisper.cpp medium + large-v3-turbo on the same 10 clips. Local only.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const here = dirname(fileURLToPath(import.meta.url));
const clips = JSON.parse(readFileSync(join(here, 'results/watch4-clips/clips.json'), 'utf8')).clips;
const existing = JSON.parse(readFileSync(join(here, 'results/watch4-stt.json'), 'utf8'));
const CLI = process.env.WHISPER_CLI || '/tmp/whisper.cpp/build/bin/whisper-cli';
const MODELS = {
  medium: '/tmp/whisper-models/ggml-medium.bin',
  'large-v3-turbo': '/tmp/whisper-models/ggml-large-v3-turbo.bin',
};
const SURVEY_HINT =
  'Construction site survey. Words and item names: Cat6A, IDF, CAM-2-14, mullion, D-117, Door 4.2, 310H-R1409, VAV-12.';

function words(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.'-]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}
function levenshtein(a, b) {
  const m = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i += 1) m[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) m[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return m[a.length][b.length];
}
function wer(ref, hyp) {
  const r = words(ref);
  const h = words(hyp);
  if (!r.length) return h.length ? 1 : 0;
  return levenshtein(r, h) / r.length;
}
function stripPrompt(text, prompt) {
  const raw = (text || '').trim();
  if (!prompt) return raw;
  const head = prompt.trim().replace(/\.$/, '');
  const low = raw.toLowerCase();
  if (low.startsWith(head.toLowerCase())) return raw.slice(head.length).replace(/^[\s.,:;-]+/, '');
  const marker = 'words and item names:';
  if (low.includes(marker)) return raw.slice(low.indexOf(marker) + marker.length).replace(/^[\s.,]+/, '');
  return raw;
}
function transcribe(modelPath, wav, prompt) {
  const env = { ...process.env, LD_LIBRARY_PATH: `/tmp/whisper.cpp/build/bin:${process.env.LD_LIBRARY_PATH || ''}` };
  const args = ['-m', modelPath, '-f', wav, '-l', 'en', '-nt', '-np', '-t', '4'];
  if (prompt) args.push('--prompt', prompt);
  const t0 = performance.now();
  const proc = spawnSync(CLI, args, { encoding: 'utf8', env, timeout: 180000 });
  const ms = performance.now() - t0;
  const lines = String(proc.stdout || '').split('\n').map((s) => s.trim()).filter(Boolean);
  return { text: stripPrompt(lines.at(-1) || '', prompt), ms: Math.round(ms), status: proc.status, err: String(proc.stderr || '').slice(-300) };
}
function tagHits(expected, heard) {
  const pool = String(heard || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  let found = 0;
  const missing = [];
  for (const tag of expected) {
    const key = tag.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (key && pool.includes(key)) found += 1;
    else missing.push(tag);
  }
  return { needed: expected.length, found, missing };
}

const rows = [];
for (const model of Object.keys(MODELS)) {
  for (const hintKind of ['none', 'survey']) {
    const prompt = hintKind === 'survey' ? SURVEY_HINT : '';
    for (const clip of clips) {
      const r = transcribe(MODELS[model], clip.wav, prompt);
      const tags = tagHits(clip.tags, r.text);
      const row = {
        id: clip.id, model, hint: hintKind, gold: clip.gold, hyp: r.text,
        wer: Number(wer(clip.gold, r.text).toFixed(3)),
        tag_needed: tags.needed, tag_found: tags.found, tag_missing: tags.missing,
        ms: r.ms, sec: clip.sec, note: clip.note, status: r.status,
      };
      rows.push(row);
      process.stdout.write(`${model}/${hintKind}/${clip.id} WER=${row.wer} tags=${tags.found}/${tags.needed} ${r.ms}ms status=${r.status}\n${r.text}\n`);
    }
  }
}

function summarize(filter) {
  const xs = rows.filter(filter);
  const n = xs.length;
  if (!n) return null;
  const tagNeed = xs.reduce((a, r) => a + r.tag_needed, 0);
  const tagFound = xs.reduce((a, r) => a + r.tag_found, 0);
  return {
    n,
    mean_wer: Number((xs.reduce((a, r) => a + r.wer, 0) / n).toFixed(3)),
    tag_acc: `${tagFound}/${tagNeed}`,
    tag_pct: Number(((100 * tagFound) / tagNeed).toFixed(1)),
    mean_ms: Math.round(xs.reduce((a, r) => a + r.ms, 0) / n),
  };
}

const summary = { ...existing.summary };
for (const model of Object.keys(MODELS)) {
  for (const hint of ['none', 'survey']) {
    summary[`${model}/${hint}`] = summarize((r) => r.model === model && r.hint === hint);
  }
}
const hard = ['c02', 'c05', 'c07', 'c08'];
const hardRows = rows.filter((r) => hard.includes(r.id) && r.hint === 'survey');
const payload = {
  when: new Date().toISOString(),
  engine: 'whisper.cpp local medium + large-v3-turbo',
  spend_usd: 0,
  summary_new: Object.fromEntries(Object.keys(MODELS).flatMap((m) => ['none', 'survey'].map((h) => [`${m}/${h}`, summary[`${m}/${h}`]]))),
  hard_tags_survey_hint: hardRows.map((r) => ({ id: r.id, model: r.model, hyp: r.hyp, wer: r.wer, missing: r.tag_missing })),
  rows,
};
writeFileSync(join(here, 'results/watch4-stt-bigger.json'), JSON.stringify(payload, null, 2));
console.log(JSON.stringify(payload.summary_new, null, 2));
