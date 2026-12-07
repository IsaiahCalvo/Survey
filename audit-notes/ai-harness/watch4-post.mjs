#!/usr/bin/env node
// Watch 4 probe 2: product cleanup + drawing-vocab/tag regex on local hyps.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanTranscript, snapItemNames } from '../../src/agent/voiceLoop.js';

const here = dirname(fileURLToPath(import.meta.url));
const stt = JSON.parse(readFileSync(join(here, 'results/watch4-stt.json'), 'utf8'));
const clips = JSON.parse(readFileSync(join(here, 'results/watch4-clips/clips.json'), 'utf8')).clips;
const goldById = Object.fromEntries(clips.map((c) => [c.id, c]));

const DRAWING_NAMES = ['CAM-2-14', 'D-117', 'Door 4.2', '310H-R1409', 'VAV-12'];
const TRADE = ['Cat6A', 'IDF', 'mullion'];
const VOCAB = [...DRAWING_NAMES, ...TRADE];

const FILLER_WORD_RE = /\b(um+|uh+|erm|ah|like|you know|kind of|sort of)\b[,\s]*/gi;

function words(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.'-]+/gu, ' ')
    .replace(/(\d)\.(?=\d)/g, '$1DOT')
    .replace(/\./g, ' ')
    .replace(/DOT/g, '.')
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

function alnum(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function tagHits(expected, heard) {
  const pool = alnum(heard);
  let found = 0;
  const missing = [];
  for (const tag of expected) {
    const key = alnum(tag);
    if (key && pool.includes(key)) found += 1;
    else missing.push(tag);
  }
  return { needed: expected.length, found, missing };
}

function walkthruClean(text) {
  return String(text || '')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(FILLER_WORD_RE, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ');
}

function walkthruBuiltin(text) {
  // Product BUILTIN_TRANSCRIPT_CLEANUP_RULES: Verkada / Eastern Datacom only.
  return String(text)
    .replace(/\bvercada\b/gi, 'Verkada')
    .replace(/\bverkata\b/gi, 'Verkada')
    .replace(/\bverkada\b/gi, 'Verkada');
}

function productSurvey(text) {
  return snapItemNames(cleanTranscript(text), DRAWING_NAMES);
}

function productWalkthru(text) {
  return walkthruBuiltin(walkthruClean(text));
}

function maxDist(canon) {
  const n = alnum(canon).length;
  if (n <= 4) return 0;
  if (n <= 6) return 1;
  return 2;
}

function snapToken(token, vocab) {
  const key = alnum(token);
  if (!key) return token;
  const hits = vocab
    .map((name) => ({ name, d: levenshtein(key, alnum(name)) }))
    .filter((x) => x.d <= maxDist(x.name))
    .sort((a, b) => a.d - b.d || b.name.length - a.name.length);
  if (!hits.length) return token;
  if (hits[0].d === 0) return hits[0].name;
  if (hits.length === 1 || hits[0].d < hits[1].d) return hits[0].name;
  return token;
}

function drawingVocab(text) {
  // Token snap, then a second pass for glued errors ("Polcat6A", "mulioN").
  const snapped = String(text || '')
    .split(/(\s+)/)
    .map((tok) => (/^\s+$/.test(tok) ? tok : snapToken(tok, VOCAB)))
    .join('');
  let out = snapped;
  for (const name of VOCAB) {
    const key = alnum(name);
    out = out.replace(/[A-Za-z0-9]{3,}/g, (tok) => {
      const t = alnum(tok);
      if (t.includes(key) && t !== key && key.length >= 4) return name;
      if (levenshtein(t, key) <= maxDist(name) && t.length >= key.length - 1) return name;
      return tok;
    });
  }
  return out;
}

function fullRules(text) {
  return drawingVocab(productSurvey(productWalkthru(text)));
}

const FOCUS = stt.rows.filter((r) => r.model === 'small' && r.hint === 'survey');

function scorePass(name, fn, rows) {
  const scored = rows.map((r) => {
    const after = fn(r.hyp);
    const gold = goldById[r.id];
    const tags = tagHits(gold.tags, after);
    return {
      id: r.id,
      gold: r.gold,
      before: r.hyp,
      after,
      wer_before: r.wer,
      wer_after: Number(wer(r.gold, after).toFixed(3)),
      tag_before: `${r.tag_found}/${r.tag_needed}`,
      tag_after: `${tags.found}/${tags.needed}`,
      tag_missing_after: tags.missing,
      changed: after !== r.hyp,
    };
  });
  const n = scored.length;
  const meanBefore = scored.reduce((a, x) => a + x.wer_before, 0) / n;
  const meanAfter = scored.reduce((a, x) => a + x.wer_after, 0) / n;
  const tagNeed = rows.reduce((a, r) => a + r.tag_needed, 0);
  const tagBefore = rows.reduce((a, r) => a + r.tag_found, 0);
  const tagAfter = scored.reduce((a, x) => a + Number(x.tag_after.split('/')[0]), 0);
  const fixedClips = scored.filter((x) => x.wer_after < x.wer_before - 1e-9).length;
  const worse = scored.filter((x) => x.wer_after > x.wer_before + 1e-9).length;
  return {
    name,
    n,
    mean_wer_before: Number(meanBefore.toFixed(3)),
    mean_wer_after: Number(meanAfter.toFixed(3)),
    tag_before: `${tagBefore}/${tagNeed}`,
    tag_after: `${tagAfter}/${tagNeed}`,
    clips_improved: fixedClips,
    clips_worse: worse,
    clips_changed: scored.filter((x) => x.changed).length,
    rows: scored,
  };
}

const passes = [
  scorePass('product Survey cleanTranscript+snapItemNames', productSurvey, FOCUS),
  scorePass('product Walkthru cleanTranscriptText+builtin', productWalkthru, FOCUS),
  scorePass('drawing vocab + tag regex (audit-only)', drawingVocab, FOCUS),
  scorePass('product then drawing vocab', fullRules, FOCUS),
];

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  hyps: 'watch4-stt.json small/survey',
  drawing_names: DRAWING_NAMES,
  trade: TRADE,
  passes: passes.map(({ rows, ...rest }) => rest),
  detail: Object.fromEntries(passes.map((p) => [p.name, p.rows])),
};
writeFileSync(join(here, 'results/watch4-post.json'), JSON.stringify(payload, null, 2));
for (const p of passes) {
  console.log(`${p.name}: WER ${p.mean_wer_before} → ${p.mean_wer_after}  tags ${p.tag_before} → ${p.tag_after}  improved ${p.clips_improved}/10 worse ${p.clips_worse}`);
}
