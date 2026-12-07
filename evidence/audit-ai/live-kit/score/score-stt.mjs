#!/usr/bin/env node
// Score live (or local) STT hyps against live-kit/gold.json.
// Input JSON: { "hyps": [ { "id": "c01", "hyp": "..." }, ... ] }
//   or { "c01": "text", ... }
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const gold = JSON.parse(readFileSync(join(here, '../gold.json'), 'utf8'));
const DICT = [...gold.drawing_tags, ...gold.trade_tags];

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

function alnum(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function tagsIn(hyp) {
  const pool = alnum(hyp);
  return DICT.filter((t) => pool.includes(alnum(t)));
}

const inputPath = process.argv[2];
if (!inputPath) {
  console.error('usage: node score-stt.mjs hyps.json');
  process.exit(2);
}
const raw = JSON.parse(readFileSync(inputPath, 'utf8'));
const hyps = Array.isArray(raw.hyps)
  ? Object.fromEntries(raw.hyps.map((r) => [r.id, r.hyp]))
  : raw.hyps || raw;

let slotsHit = 0;
const rows = [];
for (const clip of gold.clips) {
  const hyp = hyps[clip.id] || '';
  const w = wer(clip.gold, hyp);
  const hit = clip.tags.filter((t) => alnum(hyp).includes(alnum(t)));
  slotsHit += hit.length;
  rows.push({
    id: clip.id,
    gold: clip.gold,
    hyp,
    wer: Number(w.toFixed(3)),
    tags_gold: clip.tags,
    tags_hit: hit,
    tags: `${hit.length}/${clip.tags.length}`,
  });
}
const meanWer = rows.reduce((a, r) => a + r.wer, 0) / rows.length;
const out = {
  mean_wer: Number(meanWer.toFixed(3)),
  tag_slots: `${slotsHit}/16`,
  vs_local_medium_survey: { wer: gold.local_baseline.medium_survey_wer, tags: gold.local_baseline.medium_survey_raw_tags },
  caribbean_refuse: /cdm-?2-?40/i.test(JSON.stringify(hyps)) ? 'CDM-2-40 present — must not snap to CAM-2-14' : 'no Caribbean miss in this hyp set',
  rows,
};
console.log(JSON.stringify(out, null, 2));
