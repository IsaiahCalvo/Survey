#!/usr/bin/env node
// Watch 4 — local 20-turn Talk stand-in for parked probe 3.
// Product runOfflineTurn first; leftover turns measure the real POST body
// vs watch-3 estimate (#2243). Two leftovers go through ollama. Spend $0.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createSurveyAgentToolbox } from '../../src/agent/surveyAgentTools.js';
import { runOfflineTurn } from '../../src/agent/offlineHelper.js';
import { compactHistory } from '../../src/agent/surveyAgentClient.js';
import {
  SURVEY_AGENT_SYSTEM_PROMPT,
  buildSurveyAgentTools,
} from '../../supabase/functions/_shared/surveyAgentSpec.js';

const here = dirname(fileURLToPath(import.meta.url));
const tok = (chars) => Math.ceil(chars / 4);
const PRICE_IN = 0.40 / 1e6;
const PRICE_OUT = 1.60 / 1e6;

const TEMPLATE = {
  name: 'Security',
  answerSet: [{ value: 'Y', tone: 'good' }, { value: 'N', tone: 'bad' }, { value: 'N/A', tone: 'neutral' }],
  entities: [{ id: 'ent-installed', name: 'Installed' }, { id: 'ent-commissioned', name: 'Commissioned' }],
  modules: [{
    id: 'mod-1',
    name: 'Installation',
    categories: [
      {
        id: 'cat-door',
        name: 'Door',
        checklist: [
          { id: 'chk-cable', text: 'Cables pulled' },
          { id: 'chk-reader', text: 'Card reader installed' },
          { id: 'chk-lock', text: 'Lock installed' },
          { id: 'chk-power', text: 'Power at the door' },
          { id: 'chk-damage', text: 'No damage' },
        ],
      },
      {
        id: 'cat-cam',
        name: 'Cameras',
        checklist: [
          { id: 'chk-mounted', text: 'Mounted' },
          { id: 'chk-aim', text: 'Aimed' },
        ],
      },
      {
        id: 'cat-vav',
        name: 'VAV',
        checklist: [{ id: 'chk-noise', text: 'No unusual noise' }],
      },
    ],
  }],
};

function fakeBridge() {
  let lastChanges = [];
  const markers = {
    m117: { name: 'D-117', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: '' } },
    m118: { name: 'D-118', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: '' } },
    m119: { name: 'D-119', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: '' } },
    m120: { name: 'D-120', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: '' } },
    m42: { name: 'Door 4.2', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: '' } },
    r1409: { name: '310H-R1409', moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: '' } },
    cam214: { name: 'CAM-2-14', moduleId: 'mod-1', categoryId: 'cat-cam', checklistResponses: {}, note: { text: '' } },
    vav12: { name: 'VAV-12', moduleId: 'mod-1', categoryId: 'cat-vav', checklistResponses: {}, note: { text: '' } },
  };
  for (let i = 21; i <= 24; i += 1) {
    markers[`m${i}`] = { name: `D-${100 + i}`, moduleId: 'mod-1', categoryId: 'cat-door', checklistResponses: {}, note: { text: '' } };
  }
  const bridge = {
    template: TEMPLATE,
    markers,
    documentId: 'doc-talk20',
    projectId: 'proj-talk20',
    canEdit: true,
    selectedMarkerId: 'm117',
    currentModuleId: 'mod-1',
    getCurrentPage: () => 2,
    getPageSize: () => ({ width: 612, height: 792 }),
    setAnswers(id, answers) {
      const responses = { ...markers[id].checklistResponses };
      for (const a of answers) responses[a.checklistItemId] = { selection: a.value };
      markers[id] = { ...markers[id], checklistResponses: responses };
    },
    setEntity(id, entityId) {
      markers[id] = { ...markers[id], entityId };
    },
    updateNote(id, updater) {
      markers[id] = { ...markers[id], note: updater(markers[id].note || {}) };
    },
    restoreMarker(id, snap) {
      markers[id] = { ...markers[id], ...snap };
    },
    showMarker() {},
    _pushChanges(changes) {
      if (changes?.length) lastChanges.push(changes);
    },
    _undo() {
      if (!lastChanges.length) return null;
      return { reverted: lastChanges.pop().length };
    },
  };
  return bridge;
}

const TURNS = [
  { id: 1, text: 'D-117 lock installed yes' },
  { id: 2, text: 'Confirm power at door D-117.' },
  { id: 3, text: 'Camera CAM-2-14 is mounted on the mullion.' },
  { id: 4, text: 'D-118 lock installed yes, card reader installed no' },
  { id: 5, text: 'The mullion at Door 4.2 is cracked.' },
  { id: 6, text: '310H-R1409 reader is kind of loose.' },
  { id: 7, text: 'Need to replace the lock at Door 4.2.' },
  { id: 8, text: 'VAV-12 on floor 2 is noisy.' },
  { id: 9, text: 'D-119 all yes' },
  { id: 10, text: 'D-120 lock installed no' },
  { id: 11, text: 'Pull Cat6A to the IDF on level 2.' },
  { id: 12, text: 'CAM-2-14 on the west mullion is aimed.' },
  { id: 13, text: 'D-121' },
  { id: 14, text: 'undo' },
  { id: 15, text: 'D-122 lock installed yes' },
  { id: 16, text: 'mark D-117 complete' },
  { id: 17, text: 'D-123 cables pulled yes' },
  { id: 18, text: 'The Cat6A run in the IDF is labeled CAM-2-14.' },
  { id: 19, text: 'Door 4.2 lock installed yes' },
  { id: 20, text: 'D-124 all N/A' },
];

const WATCH3 = {
  uncached_20turn_tokens: 133755,
  prefix_cached_20turn_tokens: 8709,
  compact_at: 16,
  session_usd_uncached: 0.0552,
  session_usd_cached: 0.0052,
};

function prefixOverlap(a, b) {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i += 1;
  return n ? i / Math.max(a.length, b.length) : 0;
}

function bodyOf(tools, messages) {
  return JSON.stringify({
    model: 'gpt-4.1-mini',
    temperature: 0.2,
    tool_choice: 'auto',
    tools,
    messages: [{ role: 'system', content: SURVEY_AGENT_SYSTEM_PROMPT }, ...messages],
  });
}

function ollamaTools(prompt) {
  const started = Date.now();
  const res = spawnSync(
    'curl',
    ['-sS', '--max-time', '50', 'http://127.0.0.1:11434/api/generate', '-d', '@-'],
    {
      input: JSON.stringify({
        model: 'qwen2.5:1.5b',
        prompt,
        stream: false,
        format: 'json',
        options: { temperature: 0, num_predict: 400 },
      }),
      encoding: 'utf8',
    },
  );
  const ms = Date.now() - started;
  if (res.status !== 0) return { error: res.stderr || 'curl failed', ms };
  try {
    const parsed = JSON.parse(res.stdout);
    return { raw: parsed.response, json: JSON.parse(parsed.response || '{}'), ms };
  } catch {
    return { error: 'bad json', ms, raw: res.stdout.slice(0, 300) };
  }
}

const bridge = fakeBridge();
const toolbox = createSurveyAgentToolbox({
  getBridge: () => bridge,
  undoLastTurn: () => bridge._undo(),
});
const tools = buildSurveyAgentTools(['Y', 'N', 'N/A']);
const staticChars = SURVEY_AGENT_SYSTEM_PROMPT.length + JSON.stringify(tools).length;

let history = [];
const ctx = await toolbox.run('get_survey_context', {});
history.push(
  { role: 'assistant', content: null, tool_calls: [{ id: 'ctx-1', type: 'function', function: { name: 'get_survey_context', arguments: '{}' } }] },
  { role: 'tool', tool_call_id: 'ctx-1', content: ctx.content },
);

const rows = [];
const leftoverBodies = [];
let ollamaLeft = 2;
let compactFiredAt = null;

for (const turn of TURNS) {
  const beforeLen = compactHistory(history).length;
  if (beforeLen < history.length && compactFiredAt == null) compactFiredAt = turn.id;

  const offline = await runOfflineTurn({ text: turn.text, toolbox, bridge });
  if (offline) {
    if (offline.changes?.length) bridge._pushChanges(offline.changes);
    history.push(
      { role: 'user', content: turn.text },
      { role: 'assistant', content: offline.reply || 'Done.' },
    );
    rows.push({
      turn: turn.id,
      text: turn.text,
      path: offline.calls?.length ? 'grammar' : 'grammar-ask',
      tools: (offline.calls || []).map((c) => c.name),
      writes: (offline.changes || []).length,
      reply: String(offline.reply || '').slice(0, 120),
      tokens: 0,
      usd: 0,
      compact: compactFiredAt === turn.id,
    });
    continue;
  }

  const messages = [...compactHistory(history), { role: 'user', content: turn.text }];
  const body = bodyOf(tools, messages);
  leftoverBodies.push(body);
  const tokens = tok(body.length);
  const usd = tokens * PRICE_IN + 80 * PRICE_OUT;
  let local = null;
  if (ollamaLeft > 0) {
    ollamaLeft -= 1;
    const prompt = [
      'You are the Survey Talk agent. Return JSON only: {"tool":"set_answers|add_note|show_item|none","item":"name or null","line":"checklist line or null","value":"Y|N|N/A|null","note":"text or null"}.',
      `Open items: D-117, D-118, Door 4.2, CAM-2-14, 310H-R1409, VAV-12.`,
      `User: ${turn.text}`,
    ].join('\n');
    local = ollamaTools(prompt);
  }
  const tid = `leftover-${turn.id}`;
  history.push(
    { role: 'user', content: turn.text },
    { role: 'assistant', content: null, tool_calls: [{ id: tid, type: 'function', function: { name: 'set_answers', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: tid, content: '(not sent — leftover, no OpenAI key)' },
    { role: 'assistant', content: local?.json ? JSON.stringify(local.json) : '(model leftover — not sent, no OpenAI key)' },
  );
  rows.push({
    turn: turn.id,
    text: turn.text,
    path: 'model-leftover',
    tools: [],
    writes: 0,
    reply: local?.json ? JSON.stringify(local.json).slice(0, 160) : 'would POST gpt-4.1-mini',
    tokens,
    usd: Number(usd.toFixed(6)),
    compact: compactFiredAt === turn.id,
    ollama_ms: local?.ms || null,
    ollama: local?.json || local?.error || null,
  });
}

const grammar = rows.filter((r) => r.path !== 'model-leftover').length;
const leftover = rows.filter((r) => r.path === 'model-leftover').length;
const billedTok = rows.reduce((a, r) => a + r.tokens, 0);
const billedUsd = rows.reduce((a, r) => a + r.usd, 0);
const overlaps = leftoverBodies.slice(1).map((b, i) => Number(prefixOverlap(leftoverBodies[i], b).toFixed(3)));

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  note: 'No OpenAI. Product runOfflineTurn on a fake drawing. Leftover POST bodies measured; two leftovers sampled on qwen2.5:1.5b.',
  watch3_estimate: WATCH3,
  static_tokens: tok(staticChars),
  compact_fired_at: compactFiredAt,
  grammar_turns: grammar,
  leftover_turns: leftover,
  billed_tokens_if_openai: billedTok,
  billed_usd_if_openai: Number(billedUsd.toFixed(4)),
  vs_watch3_uncached: {
    estimate: WATCH3.uncached_20turn_tokens,
    this_run: billedTok,
    ratio: Number((billedTok / WATCH3.uncached_20turn_tokens).toFixed(3)),
  },
  leftover_prefix_overlap: overlaps,
  rows,
};

writeFileSync(join(here, 'results/watch4-talk-local.json'), JSON.stringify(payload, null, 2));

const md = [
  '# Watch 4 — local Talk 20-turn (parked probe 3 stand-in)',
  '',
  `${payload.when}. Spend **$0**. Fake drawing with D-117 / Door 4.2 / CAM-2-14 / 310H-R1409 / VAV-12. Product \`runOfflineTurn\`. No OpenAI key — leftover turns are measured POST bodies, two sampled on qwen2.5:1.5b.`,
  '',
  `| | Watch 3 estimate (every turn billed) | This run |`,
  `| --- | ---: | ---: |`,
  `| Grammar / ask (no POST) | 0 | **${grammar}/20** |`,
  `| Model leftover | 20 | **${leftover}/20** |`,
  `| Tokens billed | ${WATCH3.uncached_20turn_tokens} | **${billedTok}** (${payload.vs_watch3_uncached.ratio}×) |`,
  `| OpenAI $ if leftover posted | $${WATCH3.session_usd_uncached} | **$${payload.billed_usd_if_openai}** |`,
  `| compactHistory | turn ${WATCH3.compact_at} | ${compactFiredAt == null ? 'did not fire' : `turn ${compactFiredAt}`} |`,
  '',
  leftoverBodies.length > 1
    ? `Leftover POST prefix overlap (consecutive): ${overlaps.map((x) => `${Math.round(x * 100)}%`).join(', ')}. Static system+tools ≈ ${tok(staticChars)} tok.`
    : '',
  '',
  '| # | Path | Text | Tools / leftover | Tok |',
  '| --- | --- | --- | --- | ---: |',
];
for (const r of rows) {
  md.push(`| ${r.turn} | ${r.path} | ${r.text.replace(/\|/g, '/')} | ${(r.tools.join(', ') || r.reply).slice(0, 80)} | ${r.tokens} |`);
}
md.push('');
md.push('Grammar skip is the Talk bill, not prefix cache. Comment on #2243. Cloud 20-turn still parked.');
writeFileSync(join(here, 'results/watch4-talk-local.md'), md.join('\n'));
console.log(`grammar ${grammar}/20 leftover ${leftover}/20 billedTok ${billedTok} vs ${WATCH3.uncached_20turn_tokens} compact ${compactFiredAt} $if ${payload.billed_usd_if_openai}`);
for (const r of rows) console.log(`${r.turn} ${r.path} tok=${r.tokens} ${r.tools.join(',') || ''} ${r.reply.slice(0, 60)}`);
