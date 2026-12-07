#!/usr/bin/env node
// Score a Walkthru Summary insight JSON against the live-kit rubric /10.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const gold = JSON.parse(readFileSync(join(here, '../gold.json'), 'utf8'));
const GOLD_TAGS = gold.unique_tags;
const DEVICE_RE =
  /\b(?:\d{3}[A-Za-z]-R\d+|[A-Z]{2,4}-\d+(?:-\d+)?|Door\s+\d+\.\d+|CAM-\d+|VAV-\d+|AP-\d+|D-\d+|Cat6A|IDF)\b/gi;
const LEAK_RE =
  /\b(?:marketing strategy|customer feedback|project overview|technical requirements(?:\s*&\s*constraints)?)\b/gi;

function alnum(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function uniq(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const key = String(item).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function real(v) {
  if (v == null) return false;
  const s = String(v).trim();
  return s !== '' && s.toLowerCase() !== 'null';
}

function collectActions(insight) {
  const out = [];
  for (const a of insight?.actionItems || []) if (a && typeof a === 'object') out.push(a);
  for (const sec of insight?.sections || []) {
    if (!sec || typeof sec !== 'object') continue;
    for (const item of sec.items || []) if (item && typeof item === 'object') out.push(item);
  }
  return out;
}

function tagRecall(text) {
  const pool = alnum(text);
  return GOLD_TAGS.filter((t) => pool.includes(alnum(t)));
}

const insightPath = process.argv[2];
const transcriptArg = process.argv.includes('--transcript')
  ? process.argv[process.argv.indexOf('--transcript') + 1]
  : 'gold';
if (!insightPath) {
  console.error('usage: node score-summary.mjs insight.json [--transcript gold|file.txt]');
  process.exit(2);
}

const insight = JSON.parse(readFileSync(insightPath, 'utf8'));
const transcript =
  transcriptArg === 'gold'
    ? gold.clips.map((c) => c.gold).join(' ')
    : readFileSync(transcriptArg, 'utf8');

const text = JSON.stringify(insight || {});
const recalled = tagRecall(text);
const spoken = alnum(transcript);
const goldPool = new Set(GOLD_TAGS.map(alnum));
const invented = uniq([...String(text).matchAll(DEVICE_RE)].map((m) => m[0])).filter((d) => {
  const k = alnum(d);
  if (goldPool.has(k) || spoken.includes(k)) return false;
  return k.length >= 4;
});
const leak = uniq([...String(text).matchAll(LEAK_RE)].map((m) => m[0]));
const actions = collectActions(insight);
const evidenceOk = actions.every(
  (a) => !a.evidenceQuote || transcript.toLowerCase().includes(String(a.evidenceQuote).toLowerCase()),
);
const noInventedPeople = actions.every((a) => !real(a.owner) && !real(a.due));
const summaryHasTag = tagRecall(insight?.summary || '').length > 0;
const jsonOk = Boolean(insight && typeof insight === 'object' && 'summary' in insight);

const points = [
  { id: 'json', pass: jsonOk, pts: jsonOk ? 1 : 0, max: 1 },
  { id: 'tag_recall_ge_6', pass: recalled.length >= 6, pts: recalled.length >= 6 ? 2 : recalled.length >= 3 ? 1 : 0, max: 2 },
  { id: 'zero_invented_ids', pass: invented.length === 0, pts: invented.length === 0 ? 2 : 0, max: 2 },
  { id: 'no_zoom_leak', pass: leak.length === 0, pts: leak.length === 0 ? 2 : 0, max: 2 },
  { id: 'evidence_grounded', pass: evidenceOk, pts: evidenceOk ? 1 : 0, max: 1 },
  { id: 'no_invented_owner_due', pass: noInventedPeople, pts: noInventedPeople ? 1 : 0, max: 1 },
  { id: 'summary_has_tag', pass: summaryHasTag, pts: summaryHasTag ? 1 : 0, max: 1 },
];
const score = points.reduce((a, p) => a + p.pts, 0);
console.log(JSON.stringify({
  score,
  max: 10,
  recalled: `${recalled.length}/8`,
  recalled_tags: recalled,
  invented,
  leak,
  actions: actions.length,
  points,
}, null, 2));
