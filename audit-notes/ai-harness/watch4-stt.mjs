#!/usr/bin/env node
// Watch 4 probe 1: score local whisper.cpp tiny/base/small on 10 construction clips.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const here = dirname(fileURLToPath(import.meta.url));
const clips = JSON.parse(readFileSync(join(here, 'results/watch4-clips/clips.json'), 'utf8')).clips;
const outDir = join(here, 'results');
const CLI = process.env.WHISPER_CLI || '/tmp/whisper.cpp/build/bin/whisper-cli';
const MODELS = {
  tiny: '/tmp/whisper-models/ggml-tiny.bin',
  base: '/tmp/whisper-models/ggml-base.bin',
  small: '/tmp/whisper-models/ggml-small.bin',
};

const SURVEY_HINT =
  'Construction site survey. Words and item names: Cat6A, IDF, CAM-2-14, mullion, D-117, Door 4.2, 310H-R1409, VAV-12.';
const WALKTHU_HINT =
  'Construction walkthrough. Equipment and rooms: Cat6A, IDF, CAM-2-14, mullion, D-117, Door 4.2, 310H-R1409, VAV-12.';

function words(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.'-]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function levenshtein(a, b) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const m = Array.from({ length: rows }, () => new Array(cols).fill(0));
  for (let i = 0; i <= a.length; i += 1) m[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) m[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + cost);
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
  if (low.includes(marker)) {
    return raw.slice(low.indexOf(marker) + marker.length).replace(/^[\s.,]+/, '');
  }
  return raw;
}

function transcribe(modelPath, wav, prompt) {
  const env = { ...process.env, LD_LIBRARY_PATH: `/tmp/whisper.cpp/build/bin:${process.env.LD_LIBRARY_PATH || ''}` };
  const args = ['-m', modelPath, '-f', wav, '-l', 'en', '-nt', '-np', '-t', '4'];
  if (prompt) args.push('--prompt', prompt);
  const t0 = performance.now();
  const proc = spawnSync(CLI, args, { encoding: 'utf8', env, timeout: 120000 });
  const ms = performance.now() - t0;
  const lines = String(proc.stdout || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const text = stripPrompt(lines.at(-1) || '', prompt);
  return { text, ms: Math.round(ms), stderr: (proc.stderr || '').slice(-200), status: proc.status };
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
  for (const hintKind of ['none', 'survey', 'walkthu']) {
    const prompt = hintKind === 'survey' ? SURVEY_HINT : hintKind === 'walkthu' ? WALKTHU_HINT : '';
    for (const clip of clips) {
      const r = transcribe(MODELS[model], clip.wav, prompt);
      const tags = tagHits(clip.tags, r.text);
      rows.push({
        id: clip.id,
        model,
        hint: hintKind,
        gold: clip.gold,
        hyp: r.text,
        wer: Number(wer(clip.gold, r.text).toFixed(3)),
        tag_needed: tags.needed,
        tag_found: tags.found,
        tag_missing: tags.missing,
        ms: r.ms,
        sec: clip.sec,
        note: clip.note,
      });
      process.stdout.write(`${model}/${hintKind}/${clip.id} WER=${rows.at(-1).wer} tags=${tags.found}/${tags.needed} ${r.ms}ms\n`);
    }
  }
}

function summarize(filter) {
  const xs = rows.filter(filter);
  const n = xs.length;
  const meanWer = xs.reduce((a, r) => a + r.wer, 0) / n;
  const tagNeed = xs.reduce((a, r) => a + r.tag_needed, 0);
  const tagFound = xs.reduce((a, r) => a + r.tag_found, 0);
  const meanMs = xs.reduce((a, r) => a + r.ms, 0) / n;
  return {
    n,
    mean_wer: Number(meanWer.toFixed(3)),
    tag_acc: `${tagFound}/${tagNeed}`,
    tag_pct: Number(((100 * tagFound) / tagNeed).toFixed(1)),
    mean_ms: Math.round(meanMs),
  };
}

const summary = {};
for (const model of Object.keys(MODELS)) {
  for (const hint of ['none', 'survey', 'walkthu']) {
    summary[`${model}/${hint}`] = summarize((r) => r.model === model && r.hint === hint);
  }
}

const payload = {
  when: new Date().toISOString(),
  engine: 'whisper.cpp local',
  openai: 'not connected — Composio openai pending',
  total_audio_sec: clips.reduce((a, c) => a + c.sec, 0),
  spend_usd: 0,
  summary,
  rows,
};
writeFileSync(join(outDir, 'watch4-stt.json'), JSON.stringify(payload, null, 2));
console.log(JSON.stringify(summary, null, 2));
