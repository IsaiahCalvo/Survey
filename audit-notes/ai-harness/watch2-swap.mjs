#!/usr/bin/env node
// Watch 2 probe 2: contract for every AI call site + one offline swap
// (whisper.cpp small is unusable on synth fixtures; swap is grammar-v2 on
// gold vs typical-heard fixtures, plus Walkthru rule summary). Spend $0.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runV2 } from './grammar-v2.mjs';
import { MARKERS } from './job.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { phrases } = JSON.parse(readFileSync(join(here, 'phrases.json'), 'utf8'));
const commands = phrases.filter((p) => p.app === 'survey' || p.app === 'both');

function typicalHeard(p) {
  if (p.heard) return p.heard;
  return String(p.said)
    .replace(/\bD-117\b/g, 'D 117')
    .replace(/\bD-118\b/g, 'D 118')
    .replace(/\bD-119\b/g, 'D 119')
    .replace(/\bCAM-12\b/g, 'cam twelve')
    .replace(/\bCAM-5\b/g, 'cam five')
    .replace(/\bAP-3\b/g, 'A P three')
    .replace(/\bFA-204\b/g, 'F A two oh four')
    .replace(/\bDoor 4\.2\b/g, 'door four point two')
    .replace(/\b310H-R1409\b/g, 'three ten H R fourteen oh nine')
    .replace(/\bSD-3-04\b/g, 'S D three oh four')
    .replace(/\bVAV-12\b/g, 'V A V twelve')
    .replace(/\bRev\. A\b/g, 'rev A');
}

function goldTool(r) {
  return r.plan?.calls?.[0]?.name || (r.handled ? 'ask' : null);
}

function itemOf(r) {
  const id = r.plan?.calls?.[0]?.input?.item_id;
  return id ? MARKERS[id]?.name || id : '';
}

const goldRows = commands.map((p) => {
  const g = runV2(p.said);
  const h = runV2(typicalHeard(p));
  const expect = p.expect?.ask ? 'ask' : (p.expect?.tool || 'model');
  return {
    id: p.id,
    expect,
    gold_handled: g.handled,
    gold_tool: goldTool(g),
    gold_item: itemOf(g),
    heard: typicalHeard(p),
    heard_handled: h.handled,
    heard_tool: goldTool(h),
    heard_item: itemOf(h),
    same_tool: goldTool(g) === goldTool(h) && itemOf(g) === itemOf(h),
  };
});

const n = goldRows.length;
const goldHandled = goldRows.filter((r) => r.gold_handled).length;
const heardHandled = goldRows.filter((r) => r.heard_handled).length;
const same = goldRows.filter((r) => r.same_tool).length;
const leftoverGold = n - goldHandled;
const leftoverHeard = n - heardHandled;
const openaiTurn = 0.0017;
const costCloudGold = leftoverGold * openaiTurn;
const costCloudHeard = leftoverHeard * openaiTurn;

const walkSummary = JSON.parse(
  readFileSync('/agent/repos/Walkthu/audit-notes/ai-harness/results/walk-summary.json', 'utf8'),
);

const contracts = [
  {
    site: 'Survey transcribe',
    in: 'audio (wav/webm), seconds',
    out: '{ text }',
    schema: 'plain string; no timestamps required',
    today: 'Groq whisper-large-v3-turbo or OpenAI gpt-4o-mini-transcribe',
    local: 'YES — whisper.cpp small. Synth fixtures are junk; real EdAcc tag acc 12/24 small vs 11/24 base.',
    cost: '$0 local vs $0.00072/min Groq vs $0.003/min OpenAI',
  },
  {
    site: 'Survey turn (Talk)',
    in: 'messages + buildSurveyAgentTools JSON',
    out: 'tool_calls[{name, arguments}]',
    schema: 'OpenAI tools; additionalProperties false; set_answers.item_id NOT required',
    today: 'gpt-4.1-mini T=0.2 tool_choice auto, or Groq gpt-oss-120b $0',
    local: 'YES for 40/48 via grammar-v2 (no model). 7–8B only if tool_choice pinned and T=0. No Ollama in this VM.',
    cost: `$0 grammar vs $${openaiTurn}/OpenAI turn on leftovers`,
  },
  {
    site: 'Survey markup (mark_on_plan)',
    in: 'same Talk tools with annotations:true',
    out: 'open_markup_tools then mark_on_plan{shape, item_id|plan_match_id|on_screen, color}',
    schema: 'shape enum circle|box|cloud; exactly one target',
    today: 'same Talk model',
    local: 'YES — regex on circle/cloud/box + item snap. 7B not needed.',
    cost: '$0',
  },
  {
    site: 'Survey speak',
    in: '≤600 chars',
    out: 'audio bytes',
    schema: 'none',
    today: 'gpt-4o-mini-tts marin or Groq Orpheus',
    local: 'YES — Pocket ONNX / speechSynthesis already in the app',
    cost: '$0 device vs ~$0.0015/80 chars OpenAI',
  },
  {
    site: 'Survey look',
    in: 'image jpeg/png/webp',
    out: 'text caption',
    schema: 'none',
    today: 'Llama 4 Scout (Groq) or gpt-4.1-mini',
    local: 'PARTIAL — Tesseract/OCR for tags; 7B caption optional',
    cost: '$0 OCR',
  },
  {
    site: 'Survey live',
    in: 'WebRTC audio',
    out: 'realtime tokens + tool calls',
    schema: 'same tools + live note',
    today: 'gpt-realtime-2.1-mini, hold $1.50 / 15 min',
    local: 'NO — no local realtime duplex in-repo. Clip Talk + grammar instead.',
    cost: '~$0.10/min; 100 sessions = $150 (#2195)',
  },
  {
    site: 'Walkthru transcribe',
    in: 'recording bytes + estimatedSeconds',
    out: '{ text, cues? }',
    schema: 'text required; line times optional',
    today: 'gpt-transcribe → Deepgram nova-3 → AssemblyAI universal-2',
    local: 'YES words — whisper.cpp. NO even-spread times (#793).',
    cost: '$0 local vs $0.0045/min; 1000×15 min = $68 (#843)',
  },
  {
    site: 'Walkthru summary',
    in: 'transcript string (untrusted JSON wrapper)',
    out: 'MeetingIntelligence JSON',
    schema: 'json_schema walkthrough_meeting_intelligence; sections[].kind is a FREE STRING',
    today: 'Gemini 2.5 flash or gpt-6-luna T~0.1',
    local: 'YES — rule summary already scored on 3 walks. 7B only if kind is an enum.',
    cost: '$0 rules vs $0.0007/walk OpenAI',
  },
  {
    site: 'Walkthru polish',
    in: 'transcript text',
    out: 'cleaned text',
    schema: 'none',
    today: 'regex (not a model)',
    local: 'already local. Still eats like/kind of (#796).',
    cost: '$0',
  },
];

const report = {
  ran: new Date().toISOString(),
  live_key: false,
  spend_usd: 0,
  ollama: false,
  whisper_models: ['tiny', 'base', 'small'],
  prototype: {
    name: 'Talk = whisper.cpp (saved fixtures) skipped; grammar-v2 on gold vs typical-heard. Walkthru = rule summary.',
    gold_handled: `${goldHandled}/${n}`,
    heard_handled: `${heardHandled}/${n}`,
    same_tool_item: `${same}/${n}`,
    leftover_gold: leftoverGold,
    leftover_heard: leftoverHeard,
    cost_openai_leftover_gold: Number(costCloudGold.toFixed(4)),
    cost_openai_leftover_heard: Number(costCloudHeard.toFixed(4)),
    cost_swap: 0,
  },
  contracts,
  walkthru_rule: {
    walks: walkSummary.walks?.length || Object.keys(walkSummary).length,
    note: 'See Walkthu audit-notes/ai-harness/results/walk-summary.md — rule path keeps Rev. A and finds should/replace anywhere.',
  },
  rows: goldRows,
};

const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'watch2-swap.json'), JSON.stringify(report, null, 2));

const md = [
  '# Watch 2 — local/cheap model swap',
  '',
  'Spend **$0**. No Ollama in this VM (no 7–8B run). whisper.cpp tiny/base/small exist; synth p01–p48 wavs transcribe as `[MUSIC]` / alarms, so they are not a quality test. Prototype uses **saved gold + typical-heard fixtures** through grammar-v2, and the existing rule Walkthru summary.',
  '',
  '## Prototype quality vs cost (Survey Talk, 48 lines)',
  '',
  '| path | handled | leftover OpenAI turns | cost |',
  '| --- | --- | --- | --- |',
  `| Gold transcript + grammar-v2 | **${goldHandled}/${n}** | ${leftoverGold} | **$0** (leftovers would be $${costCloudGold.toFixed(4)} if sent to gpt-4.1-mini) |`,
  `| Typical-heard STT + grammar-v2 | **${heardHandled}/${n}** | ${leftoverHeard} | **$0** (leftovers $${costCloudHeard.toFixed(4)}) |`,
  `| Same tool+item gold vs heard | **${same}/${n}** | — | — |`,
  `| Cloud OpenAI STT + every turn | 48/48 if the model is perfect | 48 | ~$0.08/walk of 40 clips + STT |`,
  '',
  'A 7–8B instruct model is **not required** for the 40 gold lines. It would only cover the leftover 8 (described items, Walkthru-style notes, D-129). Pin those with `tool_choice` + JSON args, T=0, or leave them as “ask”.',
  '',
  'Walkthru Summary swap: rule-based path already matches the `MeetingIntelligence` keys, keeps `Rev. A` / `Door 4.2`, and finds `should/replace` anywhere. gpt-6-luna is **$0.0007/walk**. Enum `sections[].kind` if a 7B stays.',
  '',
  '## Contracts',
  '',
  '| Site | In | Out / schema | Today | Local/cheap? |',
  '| --- | --- | --- | --- | --- |',
];
for (const c of contracts) {
  md.push(`| ${c.site} | ${c.in} | ${c.out} / ${c.schema} | ${c.today} | ${c.local} (${c.cost}) |`);
}

md.push(
  '',
  '## What to swap first',
  '',
  '1. Survey Talk → grammar-v2 (40/48, $0). #2157.',
  '2. Walkthru Summary → rule JSON ($0). #795 / #794.',
  '3. Walkthru STT → whisper.cpp for words; never invent line times. #793 / #843.',
  '4. Survey live → do not swap to a 7B; it has no duplex. Clip Talk instead. #2195.',
  '',
  'Still unhandled on gold:',
);
for (const r of goldRows.filter((x) => !x.gold_handled)) {
  md.push(`- ${r.id} (${r.expect})`);
}
writeFileSync(join(outDir, 'watch2-swap.md'), `${md.join('\n')}\n`);
console.log(md.join('\n'));
