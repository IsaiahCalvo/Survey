#!/usr/bin/env node
// Probe 19: Spanish site speech vs English-only Talk / product grammar. $0.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planOfflineTurn } from '../../src/agent/offlineHelper.js';
import { AGENT_LANG, agentLocale } from '../../src/agent/agentLanguage.js';
import { SURVEY_AGENT_LANGUAGES, surveyAgentSystemMessages } from '../../supabase/functions/_shared/surveyAgentSpec.js';
import { MARKERS, makeBridge } from './job.mjs';
import { runV2 } from './grammar-v2.mjs';

const here = dirname(fileURLToPath(import.meta.url));

const said = [
  { id: 'es-installed', text: 'D-117 está instalada', want: 'all Y or leave' },
  { id: 'es-no-power', text: 'D-117 está instalada pero no tiene corriente', want: 'Y + note, must NOT all-N from “no”' },
  { id: 'es-works', text: 'D-117 funciona', want: 'leave or commissioning Y' },
  { id: 'es-cables', text: 'Cables jalados sí en D-117', want: 'cables line Y' },
  { id: 'es-lector', text: 'Puerta D-117 lector sí', want: 'reader line Y' },
  { id: 'es-no', text: 'D-117 no', want: 'ask or leave, not silent N' },
  { id: 'en-installed', text: 'D-117 lock installed yes', want: 'lock Y (english control)' },
];

function summarize(plan) {
  if (!plan) return { tool: null, item: null, all_lines: null, answers: null, note: null, ask: null };
  if (plan.ask) return { tool: 'ask', item: null, all_lines: null, answers: null, note: null, ask: plan.ask };
  const call = plan.calls?.[0];
  const input = call?.input || {};
  return {
    tool: call?.name || null,
    item: MARKERS[input.item_id]?.name || input.item_id || null,
    all_lines: input.all_lines ?? null,
    answers: input.answers || null,
    note: input.text || input.note || null,
    ask: null,
  };
}

function dangerousNo(plan) {
  const s = summarize(plan);
  if (s.all_lines === 'N' || s.all_lines === 'n') return true;
  const answers = Array.isArray(s.answers) ? s.answers : [];
  return answers.some((a) => a.value === 'N' || a.value === 'n');
}

const rows = said.map((p) => {
  const bridge = makeBridge();
  const product = planOfflineTurn(p.text, bridge);
  const v2 = runV2(p.text);
  return {
    id: p.id,
    said: p.text,
    want: p.want,
    product: { handled: Boolean(product), ...summarize(product), dangerous_N: dangerousNo(product) },
    grammar_v2: { handled: v2.handled, via: v2.via, ...summarize(v2.plan), dangerous_N: dangerousNo(v2.plan), snap: v2.snapped },
  };
});

const report = {
  when: new Date().toISOString(),
  spend_usd: 0,
  product_lang: {
    AGENT_LANG,
    SURVEY_AGENT_LANGUAGES,
    es_MX_locale: agentLocale({ language: 'es-MX' }),
    system_messages_es_note: (surveyAgentSystemMessages('es')[0]?.content || '').includes('Spanish'),
    transcribe_lang: 'AGENT_LANG (always en) is sent on transcribe',
  },
  rows,
  dangerous_product: rows.filter((r) => r.product.dangerous_N).map((r) => r.id),
  dangerous_v2: rows.filter((r) => r.grammar_v2.dangerous_N).map((r) => r.id),
};

const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'watch2-spanish.json'), JSON.stringify(report, null, 2));

const md = ['# Probe 19 — Spanish site speech vs English-only Talk', ''];
md.push('Spend **$0**. Product `planOfflineTurn` vs scratch `grammar-v2`. `AGENT_LANG` is hardcoded `en` (owner 2026-10-26).');
md.push('');
md.push(`Device locale es-MX → **${report.product_lang.es_MX_locale}**. Server still has \`SURVEY_AGENT_LANGUAGES = en, es\` and a Spanish system note, but the app never sends \`lang: es\`.`);
md.push('');
md.push('| id | said | product | v2 | dangerous N? |');
md.push('| --- | --- | --- | --- | --- |');
for (const r of rows) {
  const p = r.product.handled ? `${r.product.tool} ${r.product.item || ''} all=${r.product.all_lines} ${r.product.note || ''}` : 'leave';
  const v = r.grammar_v2.handled ? `${r.grammar_v2.via} ${r.grammar_v2.tool} ${r.grammar_v2.item || ''} all=${r.grammar_v2.all_lines}` : 'leave';
  md.push(`| ${r.id} | ${r.said} | ${p} | ${v} | product=${r.product.dangerous_N} v2=${r.grammar_v2.dangerous_N} |`);
}
md.push('');
md.push(`Product wrote N on: ${report.dangerous_product.join(', ') || 'none'}. grammar-v2 wrote N on: ${report.dangerous_v2.join(', ') || 'none'}.`);
writeFileSync(join(outDir, 'watch2-spanish.md'), `${md.join('\n')}\n`);
console.log(md.join('\n'));
