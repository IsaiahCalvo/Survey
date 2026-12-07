#!/usr/bin/env node
// Score a live Talk 20-turn log against talk-20.json.
// Input JSON: { "turns": [ { "id": 1, "path": "grammar"|"leftover"|"ask", "tools": [], "reply": "" } ] }
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const script = JSON.parse(readFileSync(join(here, '../talk-20.json'), 'utf8'));
const inputPath = process.argv[2];
if (!inputPath) {
  console.error('usage: node score-talk.mjs live-log.json');
  process.exit(2);
}
const live = JSON.parse(readFileSync(inputPath, 'utf8'));
const rows = live.turns || live.rows || live;
const byId = new Map((Array.isArray(rows) ? rows : []).map((r) => [r.id ?? r.turn, r]));

let grammar = 0;
let leftover = 0;
let ask = 0;
const table = [];
for (const t of script.turns) {
  const got = byId.get(t.id) || {};
  const path = String(got.path || got.local_path || 'missing');
  if (path === 'grammar' || path === 'grammar-ask') grammar += 1;
  else if (path === 'ask') ask += 1;
  else leftover += 1;
  table.push({
    id: t.id,
    say: t.say,
    local_path: t.local_path,
    live_path: path,
    tools: got.tools || [],
    reply: String(got.reply || '').slice(0, 160),
  });
}
console.log(JSON.stringify({
  live: { grammar, ask, leftover, n: script.turns.length },
  local_baseline: script.local_baseline,
  vs_local: {
    grammar_delta: grammar - script.local_baseline.grammar,
    leftover_delta: leftover - script.local_baseline.leftover,
  },
  turns: table,
}, null, 2));
