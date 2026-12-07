#!/usr/bin/env node
// Watch 4 (e): 100 made-up jobsite Talk utterances vs product grammar
// after filler-strip. Spend $0. No OpenAI.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSurveyAgentToolbox } from '../../src/agent/surveyAgentTools.js';
import { planOfflineTurn, runOfflineTurn } from '../../src/agent/offlineHelper.js';
import { fakeBridge } from './watch4-drawing.mjs';

const here = dirname(fileURLToPath(import.meta.url));

const FILLER_RE = /\b(um+|uh+|erm|ah+|like|you know|kind of|sort of|please|okay|ok|so|yeah|well)\b[,\s]*/gi;

function stripFillers(text) {
  return String(text || '')
    .replace(FILLER_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CORPUS = [
  // 1–10 clean commands
  { id: 1, bucket: 'clean', text: 'D-117 lock installed yes', expect: 'grammar' },
  { id: 2, bucket: 'clean', text: 'D-118 card reader installed no', expect: 'grammar' },
  { id: 3, bucket: 'clean', text: 'D-119 cables pulled yes', expect: 'grammar' },
  { id: 4, bucket: 'clean', text: 'D-120 power at the door N/A', expect: 'grammar' },
  { id: 5, bucket: 'clean', text: 'Door 4.2 lock installed yes', expect: 'grammar' },
  { id: 6, bucket: 'clean', text: '310H-R1409 no damage yes', expect: 'grammar' },
  { id: 7, bucket: 'clean', text: 'CAM-2-14 mounted yes', expect: 'grammar' },
  { id: 8, bucket: 'clean', text: 'CAM-2-14 aimed no', expect: 'grammar' },
  { id: 9, bucket: 'clean', text: 'D-117 all yes', expect: 'grammar' },
  { id: 10, bucket: 'clean', text: 'D-118', expect: 'grammar' },
  // 11–20 fillers
  { id: 11, bucket: 'filler', text: 'um D-117 lock installed yes', expect: 'grammar' },
  { id: 12, bucket: 'filler', text: 'uh D-118 like card reader installed no', expect: 'grammar' },
  { id: 13, bucket: 'filler', text: 'yeah so D-119 cables pulled yes', expect: 'grammar' },
  { id: 14, bucket: 'filler', text: 'D-120 is kind of power at the door N/A', expect: 'grammar' },
  { id: 15, bucket: 'filler', text: 'please Door 4.2 lock installed yes', expect: 'grammar' },
  { id: 16, bucket: 'filler', text: 'well 310H-R1409 no damage yes okay', expect: 'grammar' },
  { id: 17, bucket: 'filler', text: 'CAM-2-14 is like mounted yes', expect: 'grammar' },
  { id: 18, bucket: 'filler', text: 'you know CAM-2-14 aimed no', expect: 'grammar' },
  { id: 19, bucket: 'filler', text: 'um yeah D-117 all yes', expect: 'grammar' },
  { id: 20, bucket: 'filler', text: 'ok D-118', expect: 'grammar' },
  // 21–30 spoken numbers / STT-ish names
  { id: 21, bucket: 'spoken', text: 'D one seventeen lock installed yes', expect: 'grammar' },
  { id: 22, bucket: 'spoken', text: 'D one eighteen card reader installed no', expect: 'grammar' },
  { id: 23, bucket: 'spoken', text: 'door four point two lock installed yes', expect: 'grammar' },
  { id: 24, bucket: 'spoken', text: 'camera CAM two fourteen mounted yes', expect: 'grammar' },
  { id: 25, bucket: 'spoken', text: 'VAV twelve no unusual noise no', expect: 'grammar' },
  { id: 26, bucket: 'spoken', text: 'three ten H R fourteen oh nine no damage yes', expect: 'grammar' },
  { id: 27, bucket: 'spoken', text: 'D 117 lock installed yes', expect: 'grammar' },
  { id: 28, bucket: 'spoken', text: 'CAM 2 14 aimed yes', expect: 'grammar' },
  { id: 29, bucket: 'spoken', text: 'door 4.2 cables pulled yes', expect: 'grammar' },
  { id: 30, bucket: 'spoken', text: 'VAV-12', expect: 'grammar' },
  // 31–40 long tags / 310H-R1409 variants
  { id: 31, bucket: 'longtag', text: '310H-R1409 lock installed yes', expect: 'grammar' },
  { id: 32, bucket: 'longtag', text: '310H R1409 lock installed yes', expect: 'grammar' },
  { id: 33, bucket: 'longtag', text: '310 H-R 1409 lock installed yes', expect: 'grammar' },
  { id: 34, bucket: 'longtag', text: '310H-R-1409 lock installed yes', expect: 'grammar' },
  { id: 35, bucket: 'longtag', text: '300NH-R1409 lock installed yes', expect: 'grammar' },
  { id: 36, bucket: 'longtag', text: '310H-R1400 lock installed yes', expect: 'grammar' },
  { id: 37, bucket: 'longtag', text: 'three ten H dash R fourteen zero nine lock installed yes', expect: 'grammar' },
  { id: 38, bucket: 'longtag', text: '310H-R1409 all N/A', expect: 'grammar' },
  { id: 39, bucket: 'longtag', text: '310H-R1409', expect: 'grammar' },
  { id: 40, bucket: 'longtag', text: 'reader 310H-R1409 lock installed no', expect: 'grammar' },
  // 41–50 corrections
  { id: 41, bucket: 'correction', text: 'undo', expect: 'grammar' },
  { id: 42, bucket: 'correction', text: 'undo that', expect: 'grammar' },
  { id: 43, bucket: 'correction', text: 'take that back', expect: 'grammar' },
  { id: 44, bucket: 'correction', text: 'no, make that no', expect: 'grammar' },
  { id: 45, bucket: 'correction', text: 'D-117 lock installed yes, no make that no', expect: 'grammar' },
  { id: 46, bucket: 'correction', text: 'no wait D-118 lock installed yes', expect: 'grammar' },
  { id: 47, bucket: 'correction', text: 'I mean Door 4.2 lock installed yes', expect: 'grammar' },
  { id: 48, bucket: 'correction', text: 'scratch that', expect: 'grammar' },
  { id: 49, bucket: 'correction', text: 'D-117 lock installed yes no I meant N/A', expect: 'grammar' },
  { id: 50, bucket: 'correction', text: 'cancel that', expect: 'grammar' },
  // 51–60 implied / confirm extra words
  { id: 51, bucket: 'implied', text: 'CAM-2-14 is mounted', expect: 'grammar' },
  { id: 52, bucket: 'implied', text: 'CAM-2-14 is aimed', expect: 'grammar' },
  { id: 53, bucket: 'implied', text: 'D-117 lock installed', expect: 'grammar' },
  { id: 54, bucket: 'implied', text: 'Confirm power at door D-117', expect: 'grammar' },
  { id: 55, bucket: 'implied', text: 'Confirm D-117 lock installed yes', expect: 'grammar' },
  { id: 56, bucket: 'implied', text: 'D-117 is installed', expect: 'ask' },
  { id: 57, bucket: 'implied', text: 'mark D-117 complete', expect: 'ask' },
  { id: 58, bucket: 'implied', text: 'mark D-117 Installed', expect: 'grammar' },
  { id: 59, bucket: 'implied', text: 'D-117 power at door yes', expect: 'grammar' },
  { id: 60, bucket: 'implied', text: 'Door 4.2 is locked yes', expect: 'grammar' },
  // 61–70 notes / trade leftovers
  { id: 61, bucket: 'note', text: 'D-117 note mullion cracked', expect: 'grammar' },
  { id: 62, bucket: 'note', text: 'The mullion at Door 4.2 is cracked', expect: 'leftover' },
  { id: 63, bucket: 'note', text: 'Need to replace the lock at Door 4.2', expect: 'leftover' },
  { id: 64, bucket: 'note', text: 'Pull Cat6A to the IDF on level 2', expect: 'leftover' },
  { id: 65, bucket: 'note', text: '310H-R1409 reader is kind of loose', expect: 'leftover' },
  { id: 66, bucket: 'note', text: 'CAM-2-14 on the west mullion is aimed', expect: 'leftover' },
  { id: 67, bucket: 'note', text: 'The Cat6A run in the IDF is labeled CAM-2-14', expect: 'leftover' },
  { id: 68, bucket: 'note', text: 'VAV-12 on floor 2 is noisy', expect: 'ask' },
  { id: 69, bucket: 'note', text: 'Door 4.2 note Cat6A pulled to IDF', expect: 'grammar' },
  { id: 70, bucket: 'note', text: 'CAM-2-14 note aimed at the west mullion', expect: 'grammar' },
  // 71–80 show / undo / all / N/A
  { id: 71, bucket: 'nav', text: 'D-119', expect: 'grammar' },
  { id: 72, bucket: 'nav', text: 'Door 4.2', expect: 'grammar' },
  { id: 73, bucket: 'nav', text: 'CAM-2-14', expect: 'grammar' },
  { id: 74, bucket: 'nav', text: '310H-R1409', expect: 'grammar' },
  { id: 75, bucket: 'nav', text: 'D-120 all N/A', expect: 'grammar' },
  { id: 76, bucket: 'nav', text: 'D-117 all no', expect: 'grammar' },
  { id: 77, bucket: 'nav', text: 'undo it', expect: 'grammar' },
  { id: 78, bucket: 'nav', text: 'D-118 all yes', expect: 'grammar' },
  { id: 79, bucket: 'nav', text: 'show D-117', expect: 'grammar' },
  { id: 80, bucket: 'nav', text: 'go to VAV-12', expect: 'grammar' },
  // 81–90 STT / accent shapes
  { id: 81, bucket: 'stt', text: 'Dee one seventeen lock installed yes', expect: 'grammar' },
  { id: 82, bucket: 'stt', text: 'CAM-2-14 is mounted on the mulion', expect: 'leftover' },
  { id: 83, bucket: 'stt', text: 'CDM-2-40 mounted yes', expect: 'leftover' },
  { id: 84, bucket: 'stt', text: 'door four two lock installed yes', expect: 'grammar' },
  { id: 85, bucket: 'stt', text: 'VAV 12 on floor two is noisy', expect: 'ask' },
  { id: 86, bucket: 'stt', text: 'Cat 6 A to the I D F', expect: 'leftover' },
  { id: 87, bucket: 'stt', text: 'D-117 lock install yes', expect: 'grammar' },
  { id: 88, bucket: 'stt', text: 'Door 4.2 lock in stalled yes', expect: 'grammar' },
  { id: 89, bucket: 'stt', text: 'three ten HR fourteen oh nine lock installed yes', expect: 'grammar' },
  { id: 90, bucket: 'stt', text: 'camera two fourteen aimed yes', expect: 'grammar' },
  // 91–100 mixed leftover / extra words
  { id: 91, bucket: 'extra', text: 'Camera CAM-2-14 is mounted on the mullion', expect: 'leftover' },
  { id: 92, bucket: 'extra', text: 'Confirm power at door D-117.', expect: 'leftover' },
  { id: 93, bucket: 'extra', text: 'Need to replace the lock at Door 4.2.', expect: 'leftover' },
  { id: 94, bucket: 'extra', text: 'D-117 lock installed yes and add a photo', expect: 'leftover' },
  { id: 95, bucket: 'extra', text: 'maybe D-117 lock installed yes', expect: 'leftover' },
  { id: 96, bucket: 'extra', text: 'I think Door 4.2 lock installed yes', expect: 'leftover' },
  { id: 97, bucket: 'extra', text: 'set D-117 lock installed to yes please thanks', expect: 'grammar' },
  { id: 98, bucket: 'extra', text: 'D-117 lock yes', expect: 'grammar' },
  { id: 99, bucket: 'extra', text: 'D-117 reader no', expect: 'grammar' },
  { id: 100, bucket: 'extra', text: 'D-117 cables yes reader no', expect: 'grammar' },
];

if (CORPUS.length !== 100) throw new Error(`corpus ${CORPUS.length}`);

function classify(plan) {
  if (!plan) return { path: 'leftover', tools: [], ask: null };
  if (plan.ask) return { path: 'ask', tools: [], ask: plan.ask };
  return { path: 'grammar', tools: (plan.calls || []).map((c) => c.name), ask: null };
}

function reasonOf(row, raw, stripped) {
  if (stripped.path === 'grammar') return null;
  const t = row.text.toLowerCase();
  if (/\bno,?\s+(make that|wait|i mean)|scratch that|cancel that|i meant\b/.test(t)) return 'correction';
  if (/\bconfirm\b/.test(t)) return 'confirm-extra';
  if (/\b(mullion|cat6a|idf|replace|loose|noisy|photo|maybe|i think)\b/.test(t) && !/\bnote\b/.test(t)) return 'trade-note';
  if (/\bis (mounted|aimed|installed|locked)\b/.test(t)) return 'implied-yes';
  if (/cdm-2-40|mulion|install yes|in stalled/.test(t)) return 'stt-shape';
  if (/300nh|310h-r1400|310 h-r|dash r/.test(t)) return 'long-tag-variant';
  if (stripped.path === 'ask') return 'entity-ask';
  if (/\b(show|go to)\b/.test(t)) return 'nav-verb';
  return 'unaccounted-words';
}

const ADDITIONS = {
  correction: {
    pattern: String.raw`/^(?:no,?\s+)?(?:make that|wait|i mean|scratch that|cancel that)\b/i`,
    grammar: 'If the turn starts with a correction, treat the tail as the command; optional undo of the previous write. Map scratch/cancel that → undo_last_turn.',
  },
  'confirm-extra': {
    pattern: String.raw`/\bconfirm\b/i → FILLER`,
    grammar: 'Add confirm to FILLER (with please/okay). Then "Confirm power at door D-117 yes" is the existing line+answer path.',
  },
  'implied-yes': {
    pattern: String.raw`/\bis (mounted|aimed|installed|locked)\b/i → answer Y on that line`,
    grammar: 'grammar-v2 implied-yes: a named line with no answer word means Y. Product planOfflineTurn still requires yes/no/N/A.',
  },
  'trade-note': {
    pattern: String.raw`leftover words after a named item → add_note (do not guess checklist)`,
    grammar: 'If an item is named and remaining words are not a line/answer, add_note with those words. Needs an explicit leftover-note rule, not a model.',
  },
  'long-tag-variant': {
    pattern: String.raw`/\b(\d{3})\s*H?\s*-?\s*R\s*-?\s*(\d{3,5})\b/i` + ' snap to drawing tags with unique digit tail',
    grammar: 'Spoken/STT 310H-R1409 variants (spaces, extra dash, 310H-R1400, 300NH) snap by unique digit tail already discussed on #2205 / #2157.',
  },
  'stt-shape': {
    pattern: String.raw`CDM-2-40 refuse (d=2 on 6-char); mulion → mullion via trade regex; lock install → lock installed`,
    grammar: 'Extractor from probe (a) plus a short line-alias list (install → installed). Caribbean CAM→CDM stays refused.',
  },
  'nav-verb': {
    pattern: String.raw`/^(?:show|go to|open)\s+/i` + ' strip, then bare name → show_item',
    grammar: 'Leading show/go to are FILLER for a bare item name.',
  },
  'entity-ask': {
    pattern: 'noisy/complete when not an entity name',
    grammar: 'Already asks. Teach complete → Installed via remember, or map noisy to the VAV line "No unusual noise" = N.',
  },
  'unaccounted-words': {
    pattern: 'maybe / I think / and add a photo',
    grammar: 'Hedge words (maybe, I think) as FILLER. Trailing "and add a photo" is a second command — split on and then, or leftover.',
  },
};

const bridge = fakeBridge();
const toolbox = createSurveyAgentToolbox({
  getBridge: () => bridge,
  undoLastTurn: () => bridge._undo(),
});

const rows = [];
for (const row of CORPUS) {
  const rawPlan = planOfflineTurn(row.text, bridge);
  const raw = classify(rawPlan);
  const strippedText = stripFillers(row.text);
  const strippedPlan = planOfflineTurn(strippedText, bridge);
  const stripped = classify(strippedPlan);
  const offline = await runOfflineTurn({ text: strippedText, toolbox, bridge });
  const run = offline
    ? { path: offline.calls?.length ? 'grammar' : (offline.reply ? 'ask' : 'grammar-ask'), tools: (offline.calls || []).map((c) => c.name), reply: String(offline.reply || '').slice(0, 120) }
    : { path: 'leftover', tools: [], reply: null };
  rows.push({
    ...row,
    stripped: strippedText,
    raw: raw.path,
    after_strip: stripped.path,
    run: run.path,
    tools: run.tools.length ? run.tools : stripped.tools,
    fail: stripped.path === 'leftover' || (row.expect === 'grammar' && stripped.path !== 'grammar'),
    reason: reasonOf(row, raw, stripped),
  });
}

const handled = rows.filter((r) => r.after_strip === 'grammar' || r.after_strip === 'ask').length;
const grammarOnly = rows.filter((r) => r.after_strip === 'grammar').length;
const afterRun = rows.filter((r) => r.run === 'grammar' || r.run === 'ask' || r.run === 'grammar-ask').length;
const byBucket = {};
for (const r of rows) {
  byBucket[r.bucket] ||= { n: 0, grammar: 0, ask: 0, leftover: 0 };
  byBucket[r.bucket].n += 1;
  byBucket[r.bucket][r.after_strip] += 1;
}
const failReasons = {};
for (const r of rows.filter((r) => r.after_strip === 'leftover')) {
  const k = r.reason || 'other';
  failReasons[k] = (failReasons[k] || 0) + 1;
}
const recoveredByStrip = rows.filter((r) => r.raw === 'leftover' && r.after_strip === 'grammar').length;

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  n: 100,
  handled_grammar_or_ask: handled,
  grammar: grammarOnly,
  ask: rows.filter((r) => r.after_strip === 'ask').length,
  leftover: rows.filter((r) => r.after_strip === 'leftover').length,
  pct_handled: handled,
  recovered_by_filler_strip: recoveredByStrip,
  runOfflineTurn_handled: afterRun,
  byBucket,
  failReasons,
  additions: ADDITIONS,
  leftovers: rows.filter((r) => r.after_strip === 'leftover').map((r) => ({ id: r.id, bucket: r.bucket, text: r.text, reason: r.reason })),
  rows,
};

writeFileSync(join(here, 'results/watch4-e-corpus.json'), JSON.stringify(payload, null, 2));

const md = [
  '# Watch 4 (e) — Talk grammar coverage, 100 utterances',
  '',
  `${payload.when}. Spend **$0**. Product \`planOfflineTurn\` on a fake drawing (D-117 / Door 4.2 / CAM-2-14 / 310H-R1409 / VAV-12). Filler-strip = Walkthru-style um/uh/like/kind of plus please/okay/so/yeah.`,
  '',
  `| | n |`,
  `| --- | ---: |`,
  `| Corpus | 100 |`,
  `| Grammar after strip | **${grammarOnly}/100** |`,
  `| Ask after strip | ${payload.ask}/100 |`,
  `| Handled (grammar+ask) | **${handled}/100 (${handled}%)** |`,
  `| Leftover | ${payload.leftover}/100 |`,
  `| Newly grammar after filler-strip | ${recoveredByStrip} |`,
  '',
  '| Bucket | Grammar | Ask | Leftover |',
  '| --- | ---: | ---: | ---: |',
];
for (const [k, v] of Object.entries(byBucket)) {
  md.push(`| ${k} | ${v.grammar} | ${v.ask} | ${v.leftover} |`);
}
md.push('');
md.push('### Top leftover patterns → grammar additions');
md.push('');
md.push('| Reason | n | Regex / rule |');
md.push('| --- | ---: | --- |');
for (const [k, n] of Object.entries(failReasons).sort((a, b) => b[1] - a[1])) {
  const add = ADDITIONS[k];
  md.push(`| ${k} | ${n} | \`${add?.pattern || ''}\` — ${add?.grammar || ''} |`);
}
md.push('');
md.push('Leftover lines:');
for (const r of payload.leftovers) md.push(`- **${r.id}** (${r.reason}): ${r.text}`);
writeFileSync(join(here, 'results/watch4-e-corpus.md'), md.join('\n'));
console.log(`handled ${handled}/100 grammar ${grammarOnly} ask ${payload.ask} leftover ${payload.leftover} strip-recovered ${recoveredByStrip}`);
console.log('fail', failReasons);
console.log('buckets', byBucket);
