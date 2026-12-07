#!/usr/bin/env node
// Compare unhinted vs hinted local Whisper, then grammar-v2 on the text.
// Cloud-hinted was not run (no key). Gold is the ceiling of that path.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { wordErrorRate } from './harness.mjs';
import { snapItemNames, cleanTranscript } from '../../src/agent/voiceLoop.js';
import { ITEM_NAMES, MARKERS } from './job.mjs';
import { runV2 } from './grammar-v2.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const phrases = JSON.parse(readFileSync(join(here, 'phrases.json'), 'utf8'));
const byId = Object.fromEntries(phrases.phrases.map((p) => [p.id, p]));
const commands = phrases.phrases.filter((p) => p.app === 'survey' || p.app === 'both');

function loadJsonl(name) {
  const path = join(here, 'results', name);
  try {
    return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

function tagOk(phrase, hyp) {
  const tags = phrase?.tags || [];
  if (!tags.length) return true;
  const snapped = snapItemNames(cleanTranscript(hyp), ITEM_NAMES);
  const v2 = runV2(hyp);
  const pool = `${hyp} ${snapped} ${v2.snapped || ''}`.toLowerCase().replace(/[^a-z0-9]+/g, '');
  return tags.every((tag) => pool.includes(tag.toLowerCase().replace(/[^a-z0-9]+/g, '')));
}

function jobTagOk(phrase, hyp) {
  const tags = (phrase?.tags || []).filter((t) => ITEM_NAMES.some((n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '') === t.toLowerCase().replace(/[^a-z0-9]+/g, '')) || /^(D-|CAM-|AP-|FA-|SD-|VAV-|Door |310H)/i.test(t));
  if (!tags.length) return null;
  return tagOk({ ...phrase, tags }, hyp);
}

function summarize(rows) {
  if (!rows.length) return { n: 0, wer: 0, tag_acc: '0/0', job_tag_acc: '0/0', ms_mean: 0, ms_p50: 0, grammar_handled: '0/0' };
  const n = rows.length;
  const mean = rows.reduce((a, r) => a + r.wer, 0) / n;
  const lat = rows.map((r) => r.ms).sort((a, b) => a - b);
  const pct = (p) => lat[Math.min(lat.length - 1, Math.floor((p / 100) * lat.length))] || 0;
  const job = rows.filter((r) => r.job_tag !== null);
  const cmds = rows.filter((r) => r.grammar);
  return {
    n,
    wer: Number(mean.toFixed(3)),
    tag_acc: `${rows.filter((r) => r.tag_ok).length}/${n}`,
    job_tag_acc: `${job.filter((r) => r.job_tag).length}/${job.length}`,
    grammar_handled: `${cmds.filter((r) => r.grammar.handled).length}/${cmds.length}`,
    grammar_ok: `${cmds.filter((r) => r.grammar.ok).length}/${cmds.length}`,
    ms_mean: Math.round(lat.reduce((a, b) => a + b, 0) / n),
    ms_p50: Math.round(pct(50)),
    ms_p95: Math.round(pct(95)),
  };
}

function decorate(rows) {
  return rows.map((r) => {
    const phrase = byId[r.id];
    const gold = phrase?.said || r.said || '';
    const v2 = (phrase?.app === 'survey' || phrase?.app === 'both') ? runV2(r.text) : null;
    const expectTool = phrase?.expect?.tool;
    const expectAsk = Boolean(phrase?.expect?.ask);
    const tool = v2?.plan?.calls?.[0]?.name || (v2?.plan?.ask ? 'ask' : null);
    const item = v2?.plan?.calls?.[0]?.input?.item_id ? (MARKERS[v2.plan.calls[0].input.item_id]?.name || null) : null;
    const ok = v2 ? (expectAsk ? Boolean(v2.plan?.ask)
      : expectTool ? tool === expectTool && (!phrase.expect?.item || item === phrase.expect.item)
        : !v2.handled) : null;
    return {
      ...r,
      wer: Number(wordErrorRate(gold, r.text).toFixed(3)),
      tag_ok: tagOk(phrase, r.text),
      job_tag: jobTagOk(phrase, r.text),
      grammar: v2 ? { handled: v2.handled, ok, via: v2.via, tool, item, snap: v2.snapped } : null,
    };
  });
}

function pack(rows) {
  const slice = (pred) => summarize(rows.filter(pred));
  return {
    all: slice(() => true),
    real_edacc: slice((r) => r.source === 'edacc'),
    synth: slice((r) => r.source === 'synth'),
    commands_clean: slice((r) => r.cond === 'clean' && r.grammar),
    commands_all: slice((r) => r.grammar),
    samples_clean: rows.filter((r) => r.cond === 'clean' && r.grammar).slice(0, 12).map((r) => ({
      id: r.id, said: r.said, hyp: r.text, tag_ok: r.tag_ok, handled: r.grammar?.handled, tool: r.grammar?.tool, item: r.grammar?.item, ms: r.ms,
    })),
    edacc_clean: rows.filter((r) => r.source === 'edacc' && r.cond === 'clean').map((r) => ({
      id: r.id, said: r.said, hyp: r.text, tag_ok: r.tag_ok, ms: r.ms,
    })),
  };
}

const goldRows = commands.map((p) => {
  const v2 = runV2(p.said);
  return {
    id: p.id,
    text: p.said,
    said: p.said,
    ms: 0,
    source: 'gold',
    cond: 'clean',
    wer: 0,
    tag_ok: tagOk(p, p.said),
    job_tag: jobTagOk(p, p.said),
    grammar: { handled: v2.handled, ok: true, via: v2.via, tool: v2.plan?.calls?.[0]?.name || (v2.plan?.ask ? 'ask' : null) },
  };
});
// Fix gold ok properly
for (const r of goldRows) {
  const p = byId[r.id];
  const expectTool = p.expect?.tool;
  const expectAsk = Boolean(p.expect?.ask);
  const v2 = runV2(p.said);
  const tool = v2.plan?.calls?.[0]?.name || (v2.plan?.ask ? 'ask' : null);
  const item = v2.plan?.calls?.[0]?.input?.item_id ? MARKERS[v2.plan.calls[0].input.item_id]?.name : null;
  r.grammar.ok = expectAsk ? Boolean(v2.plan?.ask)
    : expectTool ? tool === expectTool && (!p.expect?.item || item === p.expect.item)
      : !v2.handled;
  r.grammar.handled = v2.handled;
}

const report = {
  prompt: readFileSync(join(here, 'hint-prompt.txt'), 'utf8').trim(),
  cloud_hinted: {
    ran: false,
    reason: 'No OpenAI/Groq key. Did not call the cloud transcribe path (no live spend).',
    same_prompt: true,
    ceiling: 'gold transcript + grammar-v2 = 40/48 handled, tag 42/54 on the phrase set.',
  },
  gold: pack(goldRows),
  unhinted: {},
  hinted: {},
};

for (const model of ['base', 'small']) {
  report.unhinted[model] = pack(decorate(loadJsonl(`whisper-${model}.jsonl`)));
  report.hinted[model] = pack(decorate(loadJsonl(`whisper-${model}-hinted.jsonl`)));
}

mkdirSync(join(here, 'results'), { recursive: true });
writeFileSync(join(here, 'results/hinted-score.json'), JSON.stringify(report, null, 2));

const md = ['# Hinted local Whisper vs unhinted vs cloud-hinted ceiling', ''];
md.push('Local `--prompt` is the same string the cloud path sends (`Construction site survey. Words and item names: …`). Cloud-hinted was **not run** (no key, no spend). Gold is that path’s ceiling.');
md.push('');
md.push(`Prompt: \`${report.prompt}\``);
md.push('');
md.push('| path | set | n | WER | all tags | job tags | grammar handled | grammar ok | mean ms | p50 |');
md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
function row(path, set, v) {
  md.push(`| ${path} | ${set} | ${v.n} | ${v.wer} | ${v.tag_acc} | ${v.job_tag_acc} | ${v.grammar_handled} | ${v.grammar_ok} | ${v.ms_mean} | ${v.ms_p50} |`);
}
row('cloud-hinted ceiling (gold)', '48 commands', report.gold.commands_clean);
for (const model of ['base', 'small']) {
  for (const [label, packObj] of [['unhinted', report.unhinted[model]], ['hinted', report.hinted[model]]]) {
    row(`${model} ${label}`, 'all 216', packObj.all);
    row(`${model} ${label}`, 'real EdAcc 24', packObj.real_edacc);
    row(`${model} ${label}`, '48 commands × 4 mixes', packObj.commands_all);
    row(`${model} ${label}`, '48 commands clean', packObj.commands_clean);
  }
}
md.push('');
md.push('Job tags = D-117, CAM-12, 310H-R1409, Door 4.2, … (the open drawing). EdAcc IDs (C13P2) are not on the job, so a job hint can steal those.');
md.push('');
md.push('## Prompt contamination');
md.push('');
md.push('The cloud string includes the range `D-117 to D-119`. whisper.cpp `--prompt` often emits that range instead of the clip. Cloud Whisper was not run; this is the local-hinted risk of the same string.');
md.push('');
function contamination(rows) {
  let range = 0;
  let d117Stolen = 0;
  let foreign = 0;
  for (const r of rows) {
    const t = String(r.text || '').toLowerCase();
    if (/\bd-11[79]\s+to\s+d-11[79]\b/i.test(t) || /d-119 to d-119/.test(t)) range += 1;
    if ((r.said || '').includes('D-117') && t.includes('d-119') && !(r.said || '').includes('D-119')) d117Stolen += 1;
    if (t.includes('foreign language') || t.includes('speaking in')) foreign += 1;
  }
  return { n: rows.length, range, d117Stolen, foreign };
}
md.push('| path | n | emitted “D-11x to D-11x” | D-117 clip said D-119 | “foreign language” |');
md.push('| --- | --- | --- | --- | --- |');
for (const model of ['base', 'small']) {
  for (const [label, packObj, rows] of [
    ['unhinted', report.unhinted[model], decorate(loadJsonl(`whisper-${model}.jsonl`))],
    ['hinted', report.hinted[model], decorate(loadJsonl(`whisper-${model}-hinted.jsonl`))],
  ]) {
    const c = contamination(rows);
    md.push(`| ${model} ${label} | ${c.n} | ${c.range} | ${c.d117Stolen} | ${c.foreign} |`);
  }
}
md.push('');
md.push('## Clean EdAcc (real speech) hinted vs unhinted');
md.push('');
md.push('| id | gold | base unhinted | base hinted | small unhinted | small hinted |');
md.push('| --- | --- | --- | --- | --- | --- |');
const edaccIds = phrases.phrases.filter((p) => p.app === 'stt').map((p) => p.id);
function hyp(model, hinted, id) {
  const rows = hinted ? decorate(loadJsonl(`whisper-${model}-hinted.jsonl`)) : decorate(loadJsonl(`whisper-${model}.jsonl`));
  const r = rows.find((x) => x.id === id && x.cond === 'clean');
  return r ? `${r.tag_ok ? 'hit' : 'miss'} “${String(r.text || '').slice(0, 60)}” ${Math.round(r.ms)}ms` : '—';
}
for (const id of edaccIds) {
  const p = byId[id];
  md.push(`| ${id} | ${p.said} | ${hyp('base', false, id)} | ${hyp('base', true, id)} | ${hyp('small', false, id)} | ${hyp('small', true, id)} |`);
}
writeFileSync(join(here, 'results/hinted-score.md'), `${md.join('\n')}\n`);
console.log(md.join('\n'));
