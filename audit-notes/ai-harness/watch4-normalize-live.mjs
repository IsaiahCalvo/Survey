#!/usr/bin/env node
// Re-score Tester P3 hyps after normalizeSpokenIds. $0.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { normalizeSpokenIds } from './spec/normalizeSpokenIds.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const kit = '/tmp/survey-qa-evidence/evidence/audit-ai/live-kit';
const gold = JSON.parse(readFileSync(join(kit, 'gold.json'), 'utf8'));
const DICT = [...gold.drawing_tags, ...gold.trade_tags];
const tester = '/tmp/survey-qa-evidence/evidence/audit-ai/live-ui-tester';
const orig = JSON.parse(readFileSync(join(tester, 'p3-hyps-original.json'), 'utf8'));
const short = JSON.parse(readFileSync(join(tester, 'p4-all3-hyps-original.json'), 'utf8'));

const rewritten = {
  hyps: orig.hyps.map((r) => ({ id: r.id, hyp: normalizeSpokenIds(r.hyp, DICT), raw: r.hyp })),
};
const outDir = join(here, 'results/watch4-normalize');
mkdirSync(outDir, { recursive: true });
const hypPath = join(outDir, 'p3-hyps-normalized.json');
writeFileSync(hypPath, JSON.stringify({ hyps: rewritten.hyps.map(({ id, hyp }) => ({ id, hyp })) }, null, 1));

const score = spawnSync('node', [join(kit, 'score/score-stt.mjs'), hypPath], { encoding: 'utf8' });
const scored = JSON.parse(score.stdout || '{}');
writeFileSync(join(here, 'results/watch4-normalize-live.json'), JSON.stringify({
  when: new Date().toISOString(),
  spend_usd: 0,
  live_original_wer: 0.754,
  live_original_tags: '7/16',
  live_short_wer: 0.111,
  live_short_tags: '5/5',
  normalized: scored,
  rows: rewritten.hyps,
  short,
}, null, 2));
console.log(JSON.stringify({ mean_wer: scored.mean_wer, tag_slots: scored.tag_slots, n: rewritten.hyps.length }));
for (const r of rewritten.hyps) console.log(r.id, JSON.stringify(r.hyp));
