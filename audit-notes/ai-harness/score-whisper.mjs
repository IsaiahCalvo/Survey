#!/usr/bin/env node
// Score whisper.cpp JSONL with the same WER / tag harness.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { wordErrorRate } from './harness.mjs';
import { snapItemNames, cleanTranscript } from '../../src/agent/voiceLoop.js';
import { ITEM_NAMES } from './job.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const phrases = JSON.parse(readFileSync(join(here, 'phrases.json'), 'utf8'));
const byId = Object.fromEntries(phrases.phrases.map((p) => [p.id, p]));

function loadJsonl(path) {
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

function tagOk(phrase, hyp) {
  const tags = phrase?.tags || [];
  if (!tags.length) return true;
  const snapped = snapItemNames(cleanTranscript(hyp), ITEM_NAMES);
  const pool = `${hyp} ${snapped}`.toLowerCase().replace(/[^a-z0-9]+/g, '');
  return tags.every((tag) => pool.includes(tag.toLowerCase().replace(/[^a-z0-9]+/g, '')));
}

function summarize(rows) {
  const n = rows.length || 1;
  const wers = rows.map((r) => r.wer);
  const mean = wers.reduce((a, b) => a + b, 0) / n;
  const lat = rows.map((r) => r.ms).sort((a, b) => a - b);
  const pct = (p) => lat[Math.min(lat.length - 1, Math.floor((p / 100) * lat.length))] || 0;
  return {
    n: rows.length,
    wer: Number(mean.toFixed(3)),
    tag_acc: `${rows.filter((r) => r.tag_ok).length}/${rows.length}`,
    ms_mean: Math.round(lat.reduce((a, b) => a + b, 0) / n),
    ms_p50: Math.round(pct(50)),
    ms_p95: Math.round(pct(95)),
  };
}

const files = readdirSync(join(here, 'results')).filter((f) => /^whisper-(tiny|base|small)\.jsonl$/.test(f));
const report = {};
for (const file of files) {
  const model = file.replace('whisper-', '').replace('.jsonl', '');
  const rows = loadJsonl(join(here, 'results', file)).map((r) => {
    const phrase = byId[r.id];
    const gold = phrase?.said || r.said || '';
    return {
      ...r,
      wer: Number(wordErrorRate(gold, r.text).toFixed(3)),
      tag_ok: tagOk(phrase, r.text),
    };
  });
  const slice = (pred) => summarize(rows.filter(pred));
  report[model] = {
    all: slice(() => true),
    real_edacc: slice((r) => r.source === 'edacc'),
    synth: slice((r) => r.source === 'synth'),
    clean: slice((r) => r.cond === 'clean'),
    generator10: slice((r) => r.cond === 'generator10'),
    generator5: slice((r) => r.cond === 'generator5'),
    hammer10: slice((r) => r.cond === 'hammer10'),
    samples: rows.filter((r) => r.source === 'edacc' && r.cond === 'clean').map((r) => ({
      id: r.id, said: r.said, hyp: r.text, wer: r.wer, ms: r.ms,
    })),
  };
}

mkdirSync(join(here, 'results'), { recursive: true });
writeFileSync(join(here, 'results/whisper-score.json'), JSON.stringify(report, null, 2));
const md = ['# whisper.cpp tiny / base / small on 216 clips', ''];
md.push('| model | set | n | WER | tag acc | mean ms | p50 | p95 |');
md.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
for (const [model, parts] of Object.entries(report)) {
  for (const [k, v] of Object.entries(parts)) {
    if (k === 'samples') continue;
    md.push(`| ${model} | ${k} | ${v.n} | ${v.wer} | ${v.tag_acc} | ${v.ms_mean} | ${v.ms_p50} | ${v.ms_p95} |`);
  }
}
md.push('', 'Synth clips are formant stand-ins (no espeak). Real speech is the 6 EdAcc accents × 4 mixes. Cheap local STT should be judged on the real set.');
writeFileSync(join(here, 'results/whisper-score.md'), `${md.join('\n')}\n`);
console.log(md.join('\n'));
