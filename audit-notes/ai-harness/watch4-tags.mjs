#!/usr/bin/env node
// Watch 4 probe (a): extract tags from local whisper hyps with regex + Survey
// dictionary (snapItemNames). Score recovered / 16 gold tag slots vs raw hyps.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanTranscript, snapItemNames } from '../../src/agent/voiceLoop.js';

const here = dirname(fileURLToPath(import.meta.url));
const clips = JSON.parse(readFileSync(join(here, 'results/watch4-clips/clips.json'), 'utf8')).clips;
const stt = JSON.parse(readFileSync(join(here, 'results/watch4-stt.json'), 'utf8'));
const bigger = JSON.parse(readFileSync(join(here, 'results/watch4-stt-bigger.json'), 'utf8'));
const goldById = Object.fromEntries(clips.map((c) => [c.id, c]));

const DRAWING = ['CAM-2-14', 'D-117', 'Door 4.2', '310H-R1409', 'VAV-12'];
const TRADE = ['Cat6A', 'IDF', 'mullion'];
const DICT = [...DRAWING, ...TRADE];
const GOLD_SLOTS = clips.flatMap((c) => c.tags.map((tag) => ({ id: c.id, tag })));

function alnum(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function levenshtein(a, b) {
  const m = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i += 1) m[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) m[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      m[i][j] = Math.min(
        m[i - 1][j] + 1,
        m[i][j - 1] + 1,
        m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return m[a.length][b.length];
}

function maxDist(canon) {
  const n = alnum(canon).length;
  if (n <= 4) return 0;
  if (n <= 6) return 1;
  return 2;
}

function rawHas(hyp, tag) {
  return alnum(hyp).includes(alnum(tag));
}

function snapToDict(token, dict) {
  const key = alnum(token);
  if (!key) return null;
  const hits = dict
    .map((name) => ({ name, d: levenshtein(key, alnum(name)) }))
    .filter((x) => x.d <= maxDist(x.name))
    .sort((a, b) => a.d - b.d || b.name.length - a.name.length);
  if (!hits.length) return null;
  if (hits[0].d === 0) return hits[0].name;
  if (hits.length === 1 || hits[0].d < hits[1].d) return hits[0].name;
  return null;
}

const TAG_RES = [
  /\bCAM[- ]?\d+[- ]?\d+\b/gi,
  /\bC[A-Z]M[- ]?\d+[- ]?\d+\b/gi,
  /\bD[- ]?\d{2,4}\b/gi,
  /\bDoor\s+\d+\.\d+\b/gi,
  /\b\d{3}H?[- ]?R[- ]?\d{3,5}\b/gi,
  /\bVAV[- ]?\d+\b/gi,
  /\b(?:pol)?cat\s*[-]?\s*6\s*[-]?\s*a\b/gi,
  /\bidf\b/gi,
  /\bmul+[io][oe]?n?\b/gi,
  /\bmolyan\b/gi,
];

function regexHits(text) {
  const out = [];
  for (const re of TAG_RES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) out.push(m[0]);
  }
  return out;
}

function extract(hyp) {
  const snapped = snapItemNames(cleanTranscript(hyp), DRAWING);
  const fromRegex = regexHits(snapped);
  const tokens = snapped.split(/[^\p{L}\p{N}.-]+/u).filter(Boolean);
  const canon = new Set();
  const sources = [];
  for (const hit of [...fromRegex, ...tokens]) {
    const name = snapToDict(hit, DICT);
    if (name) {
      canon.add(name);
      sources.push({ raw: hit, canon: name });
    }
  }
  for (const name of DICT) {
    const key = alnum(name);
    if (key.length >= 4 && alnum(snapped).includes(key)) canon.add(name);
  }
  return { snapped, tags: [...canon], sources };
}

function scoreSet(label, rows) {
  const perClip = rows.map((r) => {
    const gold = goldById[r.id];
    const rawFound = gold.tags.filter((t) => rawHas(r.hyp, t));
    const ext = extract(r.hyp);
    const recovered = gold.tags.filter((t) => ext.tags.includes(t));
    const extra = ext.tags.filter((t) => !gold.tags.includes(t));
    const missing = gold.tags.filter((t) => !ext.tags.includes(t));
    return {
      id: r.id,
      hyp: r.hyp,
      gold: gold.tags,
      raw_found: rawFound,
      extracted: ext.tags,
      recovered,
      extra,
      missing,
      raw_n: rawFound.length,
      ext_n: recovered.length,
      needed: gold.tags.length,
    };
  });
  const raw = perClip.reduce((a, x) => a + x.raw_n, 0);
  const ext = perClip.reduce((a, x) => a + x.ext_n, 0);
  const extra = perClip.reduce((a, x) => a + x.extra.length, 0);
  const newly = perClip.reduce(
    (a, x) => a + x.recovered.filter((t) => !x.raw_found.includes(t)).length,
    0,
  );
  return {
    label,
    n: perClip.length,
    raw: `${raw}/16`,
    extracted: `${ext}/16`,
    newly_recovered: newly,
    extra_fp: extra,
    still_missing: 16 - ext,
    clips: perClip,
  };
}

const allRows = [...stt.rows, ...bigger.rows];
const groups = {};
for (const r of allRows) {
  const key = `${r.model}/${r.hint}`;
  (groups[key] ||= []).push(r);
}

const summaries = Object.entries(groups)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([label, rows]) => {
    const { clips: _c, ...rest } = scoreSet(label, rows);
    return rest;
  });

const focus = scoreSet('small/survey', groups['small/survey']);
const productOnly = (() => {
  const rows = groups['small/survey'];
  const per = rows.map((r) => {
    const gold = goldById[r.id];
    const after = snapItemNames(cleanTranscript(r.hyp), DRAWING);
    const found = gold.tags.filter((t) => rawHas(after, t));
    return found.length;
  });
  return per.reduce((a, n) => a + n, 0);
})();

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  gold_slots: 16,
  dictionary_survey: DRAWING,
  dictionary_trade: TRADE,
  note: 'Extractor is audit-only. Product snapItemNames only rewrites letter+digit drawing names; it does not return a tag set. Trade words (mullion, IDF) never snap.',
  product_snap_small_survey: `${productOnly}/16`,
  summaries,
  small_survey: focus,
};

writeFileSync(join(here, 'results/watch4-tags.json'), JSON.stringify(payload, null, 2));

const md = [
  '# Watch 4 probe (a) — deterministic tag extractor',
  '',
  `${payload.when}. Spend **$0**. 16 gold tag slots on the 10 made-up clips. Survey dictionary = drawing names (${DRAWING.join(', ')}). Trade regex = ${TRADE.join(', ')}. Product \`snapItemNames\` is letter+digit only.`,
  '',
  '| Engine/hint | Raw substring | Extractor | Newly recovered | False positives | Still missing |',
  '| --- | ---: | ---: | ---: | ---: | ---: |',
];
for (const s of summaries) {
  md.push(`| ${s.label} | ${s.raw} | ${s.extracted} | ${s.newly_recovered} | ${s.extra_fp} | ${s.still_missing} |`);
}
md.push('');
md.push(`Product snapItemNames alone on small/survey: **${payload.product_snap_small_survey}** (same as raw). Extractor on small/survey: **${focus.extracted}** (+${focus.newly_recovered} vs raw).`);
md.push('');
md.push('### small/survey per clip');
md.push('');
md.push('| Clip | Gold | Raw | Extracted | Newly | Missing |');
md.push('| --- | --- | --- | --- | --- | --- |');
for (const c of focus.clips) {
  const newly = c.recovered.filter((t) => !c.raw_found.includes(t));
  md.push(`| ${c.id} | ${c.gold.join(', ')} | ${c.raw_found.join(', ') || '—'} | ${c.extracted.join(', ') || '—'} | ${newly.join(', ') || '—'} | ${c.missing.join(', ') || '—'} |`);
}
md.push('');
md.push('Caribbean `CDM-2-40` stays unmapped (distance 2 on a 6-char tag). Product has no tag-set extractor today — only a rewrite. Comment on #2205.');
writeFileSync(join(here, 'results/watch4-tags.md'), md.join('\n'));
console.log(summaries.map((s) => `${s.label} raw ${s.raw} → ext ${s.extracted} +${s.newly_recovered} fp ${s.extra_fp}`).join('\n'));
console.log('small/survey detail', focus.extracted, 'newly', focus.newly_recovered);
