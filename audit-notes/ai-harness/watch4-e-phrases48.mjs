#!/usr/bin/env node
// Watch 4 tick: rewriteTalkTurn on the original 48-phrase set.
// Product baseline 24/48. grammar-v2 scratch was 40/48. Spend $0.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planOfflineTurn } from '../../src/agent/offlineHelper.js';
import { ITEM_NAMES, makeBridge, MARKERS } from './job.mjs';
import { rewriteTalkTurn } from './spec/talkGrammar.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { phrases } = JSON.parse(readFileSync(join(here, 'phrases.json'), 'utf8'));
const commands = phrases.filter((p) => p.app === 'survey' || p.app === 'both');
const PRODUCT_BASELINE = 24;
const GRAMMAR_V2 = 40;

function classify(plan) {
  if (!plan) return { path: 'leftover', tool: null, item: null };
  if (plan.ask) return { path: 'ask', tool: 'ask', item: null };
  const call = plan.calls?.[0];
  const item = call?.input?.item_id ? MARKERS[call.input.item_id]?.name : null;
  return { path: 'grammar', tool: call?.name || null, item };
}

const bridge = makeBridge();
const rows = commands.map((p) => {
  const raw = classify(planOfflineTurn(p.said, bridge));
  const rewritten = rewriteTalkTurn(p.said, { dict: ITEM_NAMES });
  const after = classify(planOfflineTurn(rewritten.text, bridge));
  const expectTool = p.expect?.tool;
  const expectAsk = Boolean(p.expect?.ask);
  const expect = expectAsk ? 'ask' : (expectTool || 'model');
  const handled = after.path === 'grammar' || after.path === 'ask';
  const ok = expectAsk ? after.path === 'ask'
    : expectTool ? after.tool === expectTool && (!p.expect?.item || after.item === p.expect.item)
      : !handled;
  return {
    id: p.id,
    said: p.said,
    expect,
    rewritten: rewritten.text,
    rules: rewritten.rules,
    raw: raw.path,
    after: after.path,
    tool: after.tool,
    item: after.item,
    handled,
    ok,
  };
});

const handled = rows.filter((r) => r.handled).length;
const ok = rows.filter((r) => r.ok).length;
const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  n: rows.length,
  product_baseline: PRODUCT_BASELINE,
  grammar_v2: GRAMMAR_V2,
  sketch_handled: handled,
  sketch_ok: ok,
  delta_vs_24: handled - PRODUCT_BASELINE,
  leftovers: rows.filter((r) => !r.handled).map((r) => ({ id: r.id, said: r.said, rewritten: r.rewritten, expect: r.expect })),
  mismatches: rows.filter((r) => !r.ok).map((r) => ({ id: r.id, expect: r.expect, after: r.after, tool: r.tool, item: r.item, said: r.said, rewritten: r.rewritten })),
  rows,
};
writeFileSync(join(here, 'results/watch4-e-phrases48.json'), JSON.stringify(payload, null, 2));

const md = [
  '# Watch 4 — rewriteTalkTurn on the original 48 phrases',
  '',
  `${payload.when}. Spend **$0**. Same job as pass 2 (\`job.mjs\`). Product \`planOfflineTurn\` unchanged.`,
  '',
  '| Path | Handled |',
  '| --- | ---: |',
  `| Product grammar | **${PRODUCT_BASELINE}/48** |`,
  `| grammar-v2 scratch (pass 2) | **${GRAMMAR_V2}/48** |`,
  `| rewriteTalkTurn + product | **${handled}/48** |`,
  `| Δ vs 24 | **${handled - PRODUCT_BASELINE}** |`,
  `| Matched original expect | ${ok}/48 |`,
  '',
  'Still leftover:',
];
for (const r of payload.leftovers) md.push(`- **${r.id}** (${r.expect}): ${r.said} → \`${r.rewritten}\``);
md.push('');
md.push('Expect mismatches (handled but wrong, or leftover when expect was a tool):');
for (const r of payload.mismatches) md.push(`- **${r.id}** expect ${r.expect} got ${r.after}/${r.tool || ''} ${r.item || ''}`);
writeFileSync(join(here, 'results/watch4-e-phrases48.md'), md.join('\n'));
console.log(JSON.stringify({
  n: rows.length, handled, ok, delta: handled - PRODUCT_BASELINE,
  leftovers: payload.leftovers.map((r) => r.id),
  mismatches: payload.mismatches.map((r) => r.id),
}, null, 2));
