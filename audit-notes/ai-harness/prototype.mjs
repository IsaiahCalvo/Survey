#!/usr/bin/env node
// Deterministic Survey command path, measured only (no product change).
//
// heard
//   → cleanTranscript (drop STT loops)
//   → snapItemNames (known tags, 5-word span)
//   → find_items (scoreItemName ≥ 0.5)
//   → planOfflineTurn (item + line + allowed answer / entity / note / undo)
//   → leftover: model
//
// planDescribedTurn (kind + number + floor) is the next no-model step; this
// prototype does not call the live toolbox, so those lines stay "model".
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planOfflineTurn } from '../../src/agent/offlineHelper.js';
import { cleanTranscript, snapItemNames } from '../../src/agent/voiceLoop.js';
import { scoreItemName } from '../../supabase/functions/_shared/surveyAgentSpec.js';
import { ITEM_NAMES, makeBridge, MARKERS } from './job.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { phrases } = JSON.parse(readFileSync(join(here, 'phrases.json'), 'utf8'));

function findItems(query) {
  return Object.entries(MARKERS)
    .map(([id, marker]) => ({ id, name: marker.name, score: scoreItemName(query, marker.name, '') }))
    .filter((m) => m.score >= 0.5)
    .sort((a, b) => b.score - a.score);
}

export function runDeterministic(text) {
  const cleaned = cleanTranscript(text);
  const snapped = snapItemNames(cleaned, ITEM_NAMES);
  const matches = findItems(snapped);
  const plan = planOfflineTurn(snapped, makeBridge());
  return {
    cleaned,
    snapped,
    matches: matches.slice(0, 3),
    handled: Boolean(plan?.calls || plan?.ask),
    plan,
  };
}

const commands = phrases.filter((p) => p.app === 'survey' || p.app === 'both');
const rows = commands.map((p) => {
  const gold = runDeterministic(p.said);
  const heard = runDeterministic(p.heard || p.said);
  const expectTool = p.expect?.tool;
  const expectAsk = Boolean(p.expect?.ask);
  const expectNone = !expectTool && !expectAsk;
  const itemOf = (plan) => MARKERS[plan?.calls?.[0]?.input?.item_id]?.name || null;
  const goldOk = expectAsk ? Boolean(gold.plan?.ask)
    : expectTool ? gold.plan?.calls?.[0]?.name === expectTool && (!p.expect?.item || itemOf(gold.plan) === p.expect.item)
      : !gold.handled;
  return {
    id: p.id,
    said: p.said,
    expect: expectAsk ? 'ask' : (expectTool || 'model'),
    gold_handled: gold.handled,
    gold_ok: goldOk,
    gold_tool: gold.plan?.calls?.[0]?.name || (gold.plan?.ask ? 'ask' : null),
    gold_item: itemOf(gold.plan),
    gold_snap: gold.snapped,
    heard_handled: heard.handled,
    heard_tool: heard.plan?.calls?.[0]?.name || (heard.plan?.ask ? 'ask' : null),
    note: p.note || null,
  };
});

const goldOk = rows.filter((r) => r.gold_ok).length;
const goldHandled = rows.filter((r) => r.gold_handled).length;
const expectedHandle = rows.filter((r) => r.expect !== 'model').length;
const report = {
  commands: rows.length,
  gold_handled: goldHandled,
  gold_ok: goldOk,
  expected_no_model: expectedHandle,
  coverage_of_all_commands: `${goldHandled}/${rows.length}`,
  coverage_of_expected_no_model: `${rows.filter((r) => r.expect !== 'model' && r.gold_ok).length}/${expectedHandle}`,
  rows,
};

mkdirSync(join(here, 'results'), { recursive: true });
writeFileSync(join(here, 'results/prototype.json'), JSON.stringify(report, null, 2));

const lines = [
  '# Deterministic Survey command path (no model)',
  '',
  `Commands in the set: ${rows.length}.`,
  `No-model path handled (tool or ask): **${goldHandled}/${rows.length}**.`,
  `Matched the expected tool/ask/leave-for-model: **${goldOk}/${rows.length}**.`,
  `Of the ${expectedHandle} lines that should not need a model: **${rows.filter((r) => r.expect !== 'model' && r.gold_ok).length}** matched.`,
  '',
  '| id | expect | handled | ok | tool | item |',
  '| --- | --- | --- | --- | --- | --- |',
];
for (const r of rows) {
  lines.push(`| ${r.id} | ${r.expect} | ${r.gold_handled} | ${r.gold_ok} | ${r.gold_tool || ''} | ${r.gold_item || ''} |`);
}
writeFileSync(join(here, 'results/prototype.md'), `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
