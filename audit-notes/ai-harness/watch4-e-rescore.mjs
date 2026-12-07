#!/usr/bin/env node
// Watch 4 (e) rescore: rewriteTalkTurn sketch then product planOfflineTurn.
// Spend $0. Do not match old leftover expects — report new % vs 53%.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planOfflineTurn } from '../../src/agent/offlineHelper.js';
import { fakeBridge } from './watch4-drawing.mjs';
import { rewriteTalkTurn } from './spec/talkGrammar.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const CORPUS = JSON.parse(readFileSync(join(here, 'spec/corpus-100.json'), 'utf8'));
if (CORPUS.length !== 100) throw new Error(`corpus ${CORPUS.length}`);

function classify(plan) {
  if (!plan) return { path: 'leftover', tools: [] };
  if (plan.ask) return { path: 'ask', tools: [], ask: plan.ask };
  return { path: 'grammar', tools: (plan.calls || []).map((c) => c.name) };
}

const bridge = fakeBridge();
const BASELINE_HANDLED = 53;
const rows = [];

for (const row of CORPUS) {
  const raw = classify(planOfflineTurn(row.text, bridge));
  const rewritten = rewriteTalkTurn(row.text);
  const after = classify(planOfflineTurn(rewritten.text, bridge));
  rows.push({
    ...row,
    rewritten: rewritten.text,
    rules: rewritten.rules,
    raw: raw.path,
    after: after.path,
    tools: after.tools,
    lifted: (raw.path === 'leftover') && (after.path === 'grammar' || after.path === 'ask'),
  });
}

const handled = rows.filter((r) => r.after === 'grammar' || r.after === 'ask').length;
const grammar = rows.filter((r) => r.after === 'grammar').length;
const ask = rows.filter((r) => r.after === 'ask').length;
const leftover = rows.filter((r) => r.after === 'leftover').length;
const lifted = rows.filter((r) => r.lifted).length;
const byBucket = {};
for (const r of rows) {
  byBucket[r.bucket] ||= { n: 0, grammar: 0, ask: 0, leftover: 0 };
  byBucket[r.bucket].n += 1;
  byBucket[r.bucket][r.after] += 1;
}

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  n: 100,
  baseline_handled: BASELINE_HANDLED,
  handled_grammar_or_ask: handled,
  grammar,
  ask,
  leftover,
  pct_handled: handled,
  delta_vs_53: handled - BASELINE_HANDLED,
  lifted_from_leftover: lifted,
  byBucket,
  leftovers: rows.filter((r) => r.after === 'leftover').map((r) => ({
    id: r.id, bucket: r.bucket, text: r.text, rewritten: r.rewritten, rules: r.rules,
  })),
  rows,
};

writeFileSync(join(here, 'results/watch4-e-rescore.json'), JSON.stringify(payload, null, 2));

const md = [
  '# Watch 4 (e) rescore — rewriteTalkTurn sketch then planOfflineTurn',
  '',
  `${payload.when}. Spend **$0**. Sketch in \`audit-notes/ai-harness/spec/talkGrammar.mjs\`. Product grammar unchanged. CDM-2-40 still refused.`,
  '',
  '| | n |',
  '| --- | ---: |',
  '| Corpus | 100 |',
  `| Product baseline (filler-strip only) | **${BASELINE_HANDLED}/100** |`,
  `| Sketch + product grammar | **${grammar}/100** |`,
  `| Sketch + product ask | ${ask}/100 |`,
  `| Handled (grammar+ask) | **${handled}/100 (${handled}%)** |`,
  `| Δ vs 53% | **${handled - BASELINE_HANDLED}** |`,
  `| Leftover | ${leftover}/100 |`,
  `| Lifted from leftover | ${lifted} |`,
  '',
  '| Bucket | Grammar | Ask | Leftover |',
  '| --- | ---: | ---: | ---: |',
];
for (const [k, v] of Object.entries(byBucket)) {
  md.push(`| ${k} | ${v.grammar} | ${v.ask} | ${v.leftover} |`);
}
md.push('');
md.push('Still leftover:');
for (const r of payload.leftovers) {
  md.push(`- **${r.id}** ${r.text} → \`${r.rewritten}\` [${r.rules.join(', ')}]`);
}
writeFileSync(join(here, 'results/watch4-e-rescore.md'), md.join('\n'));
console.log(JSON.stringify({
  handled, grammar, ask, leftover, delta: handled - BASELINE_HANDLED, lifted,
  leftovers: payload.leftovers.map((r) => r.id),
}, null, 2));
