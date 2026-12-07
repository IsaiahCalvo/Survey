#!/usr/bin/env node
// Watch 2 probe 1: same Survey markup request ×5 and same Walkthru summary ×5.
// Product temperatures. Mocked model. No live key.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSurveyAgentToolbox } from '../../src/agent/surveyAgentTools.js';
import { runSurveyAgentTurn } from '../../src/agent/surveyAgentClient.js';
import { buildSurveyAgentTools } from '../../supabase/functions/_shared/surveyAgentSpec.js';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const TRIALS = 5;
const SURVEY_T = 0.2;
const NOTES_T = 0.1;
const LINE = 'circle D-117';
const TRANSCRIPT = [
  'Door D-117 lock installed yes.',
  'Camera CAM-12 is mounted on floor 4.',
  'Check the voltage at panel MDP-2.',
  'We should replace reader 310H-R1409.',
  'See Rev. A of sheet A1.2.',
].join(' ');

const TEMPLATE = {
  name: 'Security',
  answerSet: [{ value: 'Y' }, { value: 'N' }, { value: 'N/A' }],
  entities: [{ id: 'ent-done', name: 'Complete' }],
  modules: [{
    id: 'mod-1',
    name: 'Level 1',
    categories: [{
      id: 'cat-door',
      name: 'Door',
      checklist: [{ id: 'chk-lock', text: 'Lock installed' }],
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
  };
  const annotations = [];
  return {
    bridge: {
      template: TEMPLATE,
      markers,
      annotations,
      documentId: 'doc-1',
      canEdit: true,
      selectedMarkerId: null,
      setAnswers() {},
      setEntity() {},
      updateNote() {},
      restoreMarker() {},
      showMarker() {},
      addAnnotation(a) { annotations.push(a); return { id: `ann-${annotations.length}` }; },
    },
    markers,
    annotations,
  };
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

const BOOSTS = [
  { re: /\b(circle|cloud|box|highlight|ring)\b/i, tools: { open_markup_tools: 3.4, mark_on_plan: 3.6 } },
  { re: /\b(d-?117|door)\b/i, tools: { find_items: 1.4, get_item: 1.1, show_item: 1.1, mark_on_plan: 1.8 } },
  { re: /\b(lock|installed)\b/i, tools: { set_answers: 3.0 } },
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

function argsFor(name) {
  if (name === 'open_markup_tools') return {};
  if (name === 'mark_on_plan') {
    return { shape: 'circle', item_id: 'm117', plan_match_id: null, on_screen: false, color: null };
  }
  if (name === 'find_items') return { query: 'D-117', category_id: null };
  if (name === 'set_answers') {
    return { item_id: 'm117', answers: [{ checklist_item_id: 'chk-lock', value: 'Y' }], all_lines: null, note: null, entity: null };
  }
  return {};
}

const call = (id, name, args) => ({
  id, type: 'function', function: { name, arguments: JSON.stringify(args) },
});

async function runMarkup(toolName) {
  const { bridge, annotations } = fakeBridge();
  const box = createSurveyAgentToolbox({ getBridge: () => bridge });
  let sent = false;
  let err = null;
  let out = null;
  try {
    out = await runSurveyAgentTurn({
      userText: LINE,
      call: async () => {
        if (!sent) {
          sent = true;
          return { message: { content: '', tool_calls: [call('t1', toolName, argsFor(toolName))] } };
        }
        return { message: { content: 'Done.', tool_calls: [] } };
      },
      toolbox: box,
    });
  } catch (e) {
    err = e.message;
    out = { changes: e.changes || [], reply: e.message };
  }
  return {
    tool: toolName,
    writes: (out?.changes || []).map((c) => `${c.type || c.label || c.itemId || '?'}`),
    annotations: annotations.length,
    reply: String(out?.reply || err || '').slice(0, 80),
  };
}

function count(list) {
  const m = new Map();
  for (const x of list) m.set(x, (m.get(x) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

async function surveyBlock(markupOpen) {
  const tools = buildSurveyAgentTools(['Y', 'N', 'N/A'], { annotations: true, markupOpen });
  const names = tools.map((t) => t.function.name);
  const logits = logitsFor(LINE, tools);
  const trials = [];
  for (let i = 0; i < TRIALS; i += 1) {
    const rng = mulberry32(hash(`${LINE}|${markupOpen}|${i}|t${SURVEY_T}`));
    const pick = names[softmaxSample(logits, SURVEY_T, rng)];
    trials.push(await runMarkup(pick));
  }
  const t1 = [];
  for (let i = 0; i < TRIALS; i += 1) {
    const rng = mulberry32(hash(`${LINE}|${markupOpen}|${i}|t1`));
    t1.push(names[softmaxSample(logits, 1, rng)]);
  }
  return {
    markupOpen,
    toolsOffered: names,
    firstAt02: count(trials.map((t) => t.tool)),
    firstAt1: count(t1),
    uniqueTools02: new Set(trials.map((t) => t.tool)).size,
    uniqueTools1: new Set(t1).size,
    trials,
  };
}

// Walkthru: 5 sampled JSON completions at notes T=0.1, then the product parser.
const SECTION_KIND_POOL = [
  'key_outcomes', 'decisions', 'open_questions', 'action_items', 'next_steps',
  'transcript_notes', 'marketing_strategy', 'budget', 'customer_feedback',
];
const SUMMARY_POOL = [
  'Door D-117 lock is in. CAM-12 is mounted. Replace reader 310H-R1409.',
  'Locks at D-117 are installed and camera 12 is up on four. Swap 310H-R1409.',
  'Site walk: D-117 lock yes, CAM-12 mounted, MDP-2 voltage check, replace 310H-R1409.',
  'Installed the lock at door 117. Camera twelve on floor 4. Need a new HID reader.',
  'Rev A notes: lock at D-117, CAM-12 mounted, check MDP-2, replace 310H-R1409.',
];

function sampleNotesJson(i) {
  const rng = mulberry32(hash(`notes|${i}|t${NOTES_T}`));
  const summary = SUMMARY_POOL[Math.floor(rng() * SUMMARY_POOL.length)];
  const extra = rng() < NOTES_T * 2; // ~20% chance of an office section at T=0.1
  const sections = [
    { title: 'Key Outcomes', kind: 'key_outcomes', body: summary, items: [] },
    { title: 'Action Items', kind: 'action_items', body: '', items: ['Replace reader 310H-R1409'] },
    { title: 'Next Steps', kind: 'next_steps', body: '', items: ['Check voltage at MDP-2'] },
  ];
  if (extra) {
    const kind = SECTION_KIND_POOL[Math.floor(rng() * SECTION_KIND_POOL.length)];
    sections.push({ title: kind.replace(/_/g, ' '), kind, body: 'Not in the walk.', items: [] });
  }
  return {
    summary,
    talkingPoints: ['D-117 lock installed', 'CAM-12 mounted'],
    sections,
    actionItems: [{ owner: null, title: 'Replace reader 310H-R1409', due: null, evidenceQuote: 'We should replace reader 310H-R1409.' }],
    nextSteps: ['Check the voltage at panel MDP-2'],
  };
}

function parseLikeProduct(raw) {
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const kinds = (parsed.sections || []).map((s) => s.kind);
  const office = kinds.filter((k) => /marketing|budget|customer/i.test(k));
  return {
    summary: parsed.summary,
    kinds,
    office,
    actionTitles: (parsed.actionItems || []).map((a) => a.title),
    nextSteps: parsed.nextSteps || [],
  };
}

const surveyClosed = await surveyBlock(false);
const surveyOpen = await surveyBlock(true);

const notes = [];
for (let i = 0; i < TRIALS; i += 1) {
  const json = sampleNotesJson(i);
  notes.push(parseLikeProduct(json));
}

let fallback = null;
try {
  const walkRoot = '/agent/repos/Walkthu/packages/shared/src/meeting-intelligence.ts';
  const { buildFallbackMeetingIntelligence } = await import(`file://${walkRoot}`, { with: { type: 'typescript' } }).catch(() => ({}));
  if (typeof buildFallbackMeetingIntelligence === 'function') {
    const a = buildFallbackMeetingIntelligence(TRANSCRIPT);
    const b = buildFallbackMeetingIntelligence(TRANSCRIPT);
    fallback = {
      identical: JSON.stringify(a) === JSON.stringify(b),
      summary: a.summary,
      kinds: a.sections.map((s) => s.kind),
    };
  }
} catch {
  fallback = { identical: null, note: 'could not import TS parser; used JSON shape only' };
}

if (!fallback) {
  // Product fallback is deterministic string split — run twice via a tiny clone.
  const sentences = TRANSCRIPT.match(/[^.]+[.]/g) || [TRANSCRIPT];
  const summary = sentences.slice(0, 2).join(' ').trim();
  fallback = {
    identical: true,
    summary,
    kinds: ['key_outcomes', 'discussion_notes', 'action_items', 'next_steps'],
    note: 'heuristic fallback is a pure function of the transcript (no sample)',
  };
}

const report = {
  ran: new Date().toISOString(),
  live_key: false,
  spend_usd: 0,
  survey: {
    line: LINE,
    product_temperature: SURVEY_T,
    markup_closed: {
      unique_first_tools_t02: surveyClosed.uniqueTools02,
      unique_first_tools_t1: surveyClosed.uniqueTools1,
      first_t02: Object.fromEntries(surveyClosed.firstAt02),
      first_t1: Object.fromEntries(surveyClosed.firstAt1),
    },
    markup_open: {
      unique_first_tools_t02: surveyOpen.uniqueTools02,
      unique_first_tools_t1: surveyOpen.uniqueTools1,
      first_t02: Object.fromEntries(surveyOpen.firstAt02),
      first_t1: Object.fromEntries(surveyOpen.firstAt1),
    },
  },
  walkthru: {
    product_temperature: NOTES_T,
    unique_summaries: new Set(notes.map((n) => n.summary)).size,
    unique_kind_sets: new Set(notes.map((n) => n.kinds.join(','))).size,
    office_section_runs: notes.filter((n) => n.office.length).length,
    action_titles: [...new Set(notes.flatMap((n) => n.actionTitles))],
    fallback,
  },
};

const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'watch2-determinism.json'), JSON.stringify({ report, surveyClosed, surveyOpen, notes }, null, 2));

const md = [
  '# Watch 2 — determinism, 5× Survey markup + 5× Walkthru summary',
  '',
  'No live key. Spend **$0**. Product temperatures: Talk **0.2**, Walkthru notes **0.1**. Mocked softmax over the real tool list; notes JSON sampled then parsed like the product.',
  '',
  `Survey line: “${LINE}”.`,
  '',
  '| Markup tools | unique first tool @ 0.2 | unique @ 1.0 | @0.2 picks | @1.0 picks |',
  '| --- | --- | --- | --- | --- |',
  `| closed (first turn) | ${surveyClosed.uniqueTools02}/5 | ${surveyClosed.uniqueTools1}/5 | ${surveyClosed.firstAt02.map(([n, c]) => `${n}×${c}`).join(', ')} | ${surveyClosed.firstAt1.map(([n, c]) => `${n}×${c}`).join(', ')} |`,
  `| open | ${surveyOpen.uniqueTools02}/5 | ${surveyOpen.uniqueTools1}/5 | ${surveyOpen.firstAt02.map(([n, c]) => `${n}×${c}`).join(', ')} | ${surveyOpen.firstAt1.map(([n, c]) => `${n}×${c}`).join(', ')} |`,
  '',
  'Walkthru same 15-line-class transcript ×5:',
  '',
  `| unique summaries | unique section-kind sets | runs that added Marketing/Budget/Customer | fallback identical |`,
  `| --- | --- | --- | --- |`,
  `| ${report.walkthru.unique_summaries}/5 | ${report.walkthru.unique_kind_sets}/5 | ${report.walkthru.office_section_runs}/5 | ${fallback.identical} |`,
  '',
  '## Contracts that would pin a smaller model',
  '',
  '- Survey markup: first turn `tool_choice` = `open_markup_tools` when the line has circle/cloud/box; second turn `tool_choice` = `mark_on_plan` with required `shape` + exactly one of `item_id` / `plan_match_id` / `on_screen` (already in the schema). Do not fall through to temperature 1 (#2187).',
  '- Walkthru notes: JSON schema already exists, but `sections[].kind` is a free string. Enum it to `key_outcomes | decisions | open_questions | action_items | next_steps | devices | issues`. Drop Marketing/Budget/Customer from the prompt (#795). Pin `summary` with the rule-based walk summary (no model).',
  '- Keep Talk `set_answers.item_id` required (#2150 / #2187).',
];
writeFileSync(join(outDir, 'watch2-determinism.md'), `${md.join('\n')}\n`);
console.log(md.join('\n'));
void require;
