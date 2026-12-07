#!/usr/bin/env node
// Watch probe: same line 10× through the product Talk path with a mocked
// model at temperature > 0. Notes only. No live key.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSurveyAgentToolbox } from '../../src/agent/surveyAgentTools.js';
import { runSurveyAgentTurn } from '../../src/agent/surveyAgentClient.js';
import { buildSurveyAgentTools } from '../../supabase/functions/_shared/surveyAgentSpec.js';
import { runV2 } from './grammar-v2.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const PRODUCT_T = 0.2;
const TRIALS = 10;

const TEMPLATE = {
  name: 'Security',
  answerSet: [{ value: 'Y' }, { value: 'N' }, { value: 'N/A' }],
  entities: [{ id: 'ent-done', name: 'Complete' }, { id: 'ent-sub', name: 'Subcontractor' }],
  modules: [{
    id: 'mod-1',
    name: 'Level 1',
    categories: [{
      id: 'cat-door',
      name: 'Door',
      checklist: [
        { id: 'chk-lock', text: 'Lock installed' },
        { id: 'chk-cable', text: 'Cables pulled' },
      ],
    }],
  }],
};

function fakeBridge() {
  const markers = {
    m117: {
      name: 'D-117',
      moduleId: 'mod-1',
      categoryId: 'cat-door',
      pageNumber: 1,
      bounds: { x: 1, y: 1, width: 5, height: 5 },
      checklistResponses: {},
      note: { text: 'Existing.' },
    },
    m118: {
      name: 'D-118',
      moduleId: 'mod-1',
      categoryId: 'cat-door',
      pageNumber: 1,
      bounds: { x: 20, y: 1, width: 5, height: 5 },
      checklistResponses: {},
      note: { text: '' },
    },
  };
  const bridge = {
    template: TEMPLATE,
    markers,
    documentId: 'doc-1',
    canEdit: true,
    selectedMarkerId: null,
    setAnswers: (id, answers) => {
      const responses = { ...markers[id].checklistResponses };
      for (const a of answers) responses[a.checklistItemId] = { selection: a.value };
      markers[id] = { ...markers[id], checklistResponses: responses };
    },
    setEntity: (id, entityId) => { markers[id] = { ...markers[id], entityId }; },
    updateNote: (id, updater) => { markers[id] = { ...markers[id], note: updater(markers[id].note || {}) }; },
    restoreMarker: (id, snap) => {
      markers[id] = { ...markers[id], checklistResponses: snap.checklistResponses, note: snap.note, entityId: snap.entityId };
    },
    showMarker: () => {},
  };
  return { bridge, markers };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a += 0x6D2B79F5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s) {
  let h = 2166136261;
  for (const ch of s) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function softmaxSample(logits, temperature, rng) {
  const t = Math.max(temperature, 1e-6);
  const max = Math.max(...logits);
  const exps = logits.map((z) => Math.exp((z - max) / t));
  const sum = exps.reduce((a, b) => a + b, 0);
  let r = rng() * sum;
  for (let i = 0; i < exps.length; i += 1) {
    r -= exps[i];
    if (r <= 0) return i;
  }
  return logits.length - 1;
}

function greedy(logits) {
  let best = 0;
  for (let i = 1; i < logits.length; i += 1) if (logits[i] > logits[best]) best = i;
  return best;
}

const BOOSTS = [
  { re: /\b(lock|cables?|reader|installed|pulled|mounted|yes|no|n\/a|pass|fail)\b/i, tools: { set_answers: 3.2 } },
  { re: /\bnote\b/i, tools: { add_note: 3.0, set_answers: 1.2 } },
  { re: /\b(find|where|which)\b/i, tools: { find_items: 3.0, find_on_plan: 1.5, find_described: 1.2 } },
  { re: /\b(summary|wrap up|what's left|how many)\b/i, tools: { walk_summary: 3.0, survey_status: 2.4 } },
  { re: /\b(circle|cloud|box|highlight)\b/i, tools: { open_markup_tools: 2.5, mark_on_plan: 2.2 } },
  { re: /\b(done|complete|finished|started)\b/i, tools: { set_entity: 2.8, set_answers: 1.6 } },
  { re: /\b(d-?117|d-?118|door)\b/i, tools: { find_items: 1.6, get_item: 1.4, show_item: 1.3, set_answers: 1.1 } },
];

function logitsFor(text, tools) {
  const words = new Set(String(text).toLowerCase().match(/[a-z0-9/-]+/g) || []);
  return tools.map((t) => {
    const blob = `${t.function.name} ${t.function.description}`.toLowerCase();
    let z = 0.35;
    for (const w of words) if (w.length > 2 && blob.includes(w)) z += 0.45;
    for (const b of BOOSTS) {
      if (b.re.test(text) && b.tools[t.function.name]) z += b.tools[t.function.name];
    }
    if (t.function.name === 'get_survey_context') z -= 2.5;
    return z;
  });
}

function argsFor(name, text) {
  const has117 = /d-?117/i.test(text);
  const has118 = /d-?118/i.test(text);
  const item = has118 && !has117 ? 'm118' : 'm117';
  const lockYes = /\b(lock|installed)\b/i.test(text);
  switch (name) {
    case 'set_answers':
      return lockYes
        ? { item_id: item, answers: [{ checklist_item_id: 'chk-lock', value: 'Y' }], all_lines: null, note: null, entity: null }
        : { item_id: item, answers: null, all_lines: 'Y', note: null, entity: null };
    case 'find_items':
      return { query: text, category_id: null };
    case 'get_item':
    case 'show_item':
      return { item_id: item };
    case 'add_note':
      return { item_id: item, text: text.replace(/^.*\bnote\b/i, '').trim() || text };
    case 'set_entity':
      return { item_id: item, entity_id: 'ent-done' };
    case 'walk_summary':
      return { scope: 'walk', page: null, save: false };
    case 'survey_status':
      return { page: null, all_pages: true };
    default:
      return {};
  }
}

const call = (id, name, args) => ({
  id, type: 'function', function: { name, arguments: JSON.stringify(args) },
});

async function runOnce(text, toolName) {
  const { bridge, markers } = fakeBridge();
  const box = createSurveyAgentToolbox({ getBridge: () => bridge });
  const args = argsFor(toolName, text);
  let err = null;
  let out = null;
  let sent = false;
  try {
    out = await runSurveyAgentTurn({
      userText: text,
      call: async () => {
        if (!sent) {
          sent = true;
          return { message: { content: '', tool_calls: [call('t1', toolName, args)] } };
        }
        return { message: { content: 'Nothing more.', tool_calls: [] } };
      },
      toolbox: box,
    });
  } catch (e) {
    err = e.message;
    out = { changes: e.changes || [], reply: e.message };
  }
  const writes = (out?.changes || []).map((c) => `${c.itemId || c.annotationId || '?'}:${c.label || c.type || ''}`);
  return {
    tool: toolName,
    args,
    reply: out?.reply || err,
    writes,
    lock117: markers.m117.checklistResponses['chk-lock']?.selection || null,
    entity117: markers.m117.entityId || null,
    note117: markers.m117.note?.text || '',
  };
}

const tools = buildSurveyAgentTools(['Y', 'N', 'N/A'], { annotations: false, markupOpen: false });
const names = tools.map((t) => t.function.name);

const INPUTS = [
  'D-117 lock installed',
  'D-117',
  "it's done",
];

const blocks = [];
for (const text of INPUTS) {
  const logits = logitsFor(text, tools);
  const ranked = names.map((n, i) => ({ name: n, z: Number(logits[i].toFixed(2)) }))
    .sort((a, b) => b.z - a.z)
    .slice(0, 6);
  const greedyName = names[greedy(logits)];
  const grammar = runV2(text);
  const trials = [];
  for (let i = 0; i < TRIALS; i += 1) {
    const rng = mulberry32(hash(`${text}|${i}|t0.2`));
    const pick = names[softmaxSample(logits, PRODUCT_T, rng)];
    trials.push(await runOnce(text, pick));
  }
  const t1 = [];
  for (let i = 0; i < TRIALS; i += 1) {
    const rng = mulberry32(hash(`${text}|${i}|t1`));
    t1.push(names[softmaxSample(logits, 1, rng)]);
  }
  const count = (list) => {
    const m = new Map();
    for (const x of list) m.set(x, (m.get(x) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const first = count(trials.map((t) => t.tool));
  const writes = count(trials.map((t) => t.writes.join(';') || '(none)'));
  const differ = first.length > 1 ? TRIALS - first[0][1] : 0;
  blocks.push({
    text,
    greedy: greedyName,
    grammar_tool: grammar.plan?.calls?.[0]?.name || (grammar.plan?.ask ? 'ask' : null),
    grammar_handled: grammar.handled,
    ranked,
    t02: first,
    t02_differ: differ,
    t02_writes: writes,
    t1: count(t1),
    t1_differ: count(t1).length > 1 ? TRIALS - count(t1)[0][1] : 0,
    trials: trials.map((t) => ({ tool: t.tool, writes: t.writes, lock117: t.lock117, entity117: t.entity117 })),
  });
}

const pin = {
  product: {
    talk: 'tool_choice: auto, temperature 0.2, no json_schema on chat tools',
    live: 'tool_choice: auto (Realtime), no temperature field',
    look: 'temperature 0.1, no tools',
    whisper: 'temperature 0',
    groq_retry: 'isRejectedToolCall retries one 400 tool_use_failed; that pins args, not which tool',
  },
  would_pin: [
    'Run grammar-v2 / planOfflineTurn first; only leftover lines go to the model (40/48 already).',
    'When grammar matches a record line, set tool_choice to {type:"function", function:{name:"set_answers"}} instead of auto.',
    'Mark set_answers parameters required: ["item_id","answers"] with additionalProperties false (OpenAI strict tools). Groq already 400s a call that does not fit; a required item_id stops item_name drift (#2150).',
    'Walkthru Summary already uses json_schema on OpenAI; Gemini is responseMimeType JSON only. Keep keys required; pin wording with the pass-3 rule summary.',
    'temperature 0 on Talk when the grammar did not match, or drop temperature (some Groq models refuse 0.2 and the server already retries without it).',
  ],
};

const report = {
  ran: new Date().toISOString(),
  live_key: false,
  mocked: 'softmax over product tool descriptions at T=0.2 (Talk) and T=1; first tool then run through runSurveyAgentTurn',
  trials: TRIALS,
  product_temperature: PRODUCT_T,
  blocks,
  pin,
};

mkdirSync(join(here, 'results'), { recursive: true });
writeFileSync(join(here, 'results/determinism.json'), JSON.stringify(report, null, 2));

const md = [
  '# Determinism (mocked model, temperature > 0, 10×)',
  '',
  'Same line through the **product Talk path**: `tool_choice: auto`, `temperature: 0.2`, tools from `buildSurveyAgentTools`. The model is a softmax over those tool descriptions (no live key). First sampled tool is then run through `runSurveyAgentTurn`.',
  '',
];
for (const b of blocks) {
  md.push(`## “${b.text}”`);
  md.push('');
  md.push(`Greedy (T=0): \`${b.greedy}\`. Grammar-v2: \`${b.grammar_tool || 'leave for model'}\` (handled ${b.grammar_handled}).`);
  md.push('');
  md.push(`At product **T=0.2**, first tool differed in **${b.t02_differ}/10** runs.`);
  md.push('');
  md.push('| first tool @ T=0.2 | n |');
  md.push('| --- | --- |');
  for (const [name, n] of b.t02) md.push(`| \`${name}\` | ${n} |`);
  md.push('');
  md.push('| writes | n |');
  md.push('| --- | --- |');
  for (const [w, n] of b.t02_writes) md.push(`| ${w} | ${n} |`);
  md.push('');
  md.push(`At T=1.0, first tool differed in **${b.t1_differ}/10** (${b.t1.map(([n, c]) => `\`${n}\`×${c}`).join(', ')}).`);
  md.push('');
}
md.push('## What would pin it');
for (const line of pin.would_pin) md.push(`- ${line}`);
md.push('');
md.push('Product today: Talk `tool_choice: auto` + `temperature: 0.2` and no json_schema. Groq retries one malformed tool call (`isRejectedToolCall`) — that pins **args shape**, not **which tool**. Walkthru Summary already has OpenAI `json_schema`; Gemini is JSON mime only. #2150 is item identity; this probe is first-tool identity.');
writeFileSync(join(here, 'results/determinism.md'), `${md.join('\n')}\n`);
console.log(md.join('\n'));
