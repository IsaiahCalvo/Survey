#!/usr/bin/env node
// Watch probe: no key / 429 / timeout / malformed JSON. Notes only.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSurveyAgentToolbox } from '../../src/agent/surveyAgentTools.js';
import {
  SurveyAgentError,
  makeSurveyAgentCaller,
  runSurveyAgentTurn,
  surveyAgentErrorText,
} from '../../src/agent/surveyAgentClient.js';

const here = dirname(fileURLToPath(import.meta.url));

const TEMPLATE = {
  name: 'Security',
  answerSet: [{ value: 'Y' }, { value: 'N' }],
  entities: [{ id: 'ent-done', name: 'Complete' }],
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
  };
  const snapshot = JSON.stringify(markers);
  const bridge = {
    template: TEMPLATE,
    markers,
    documentId: 'doc-1',
    canEdit: true,
    setAnswers: (id, answers) => {
      const responses = { ...markers[id].checklistResponses };
      for (const a of answers) responses[a.checklistItemId] = { selection: a.value };
      markers[id] = { ...markers[id], checklistResponses: responses };
    },
    updateNote: (id, updater) => {
      markers[id] = { ...markers[id], note: updater(markers[id].note || {}) };
    },
    restoreMarker: (id, snap) => {
      markers[id] = { ...markers[id], checklistResponses: snap.checklistResponses, note: snap.note, entityId: snap.entityId };
    },
    showMarker: () => {},
  };
  return { bridge, markers, snapshot };
}

const NAMED = {
  not_set_up: true,
  monthly_cap_reached: true,
  credit_used_up: true,
  busy_try_again: true,
  offline: true,
  sign_in_required: true,
  live_not_set_up: true,
  live_unavailable: true,
};
const GENERIC = 'The Survey agent could not answer. Check your connection and try again.';
const SERVER_CODES = [
  'not_set_up', 'monthly_cap_reached', 'credit_used_up', 'busy_try_again',
  'speech_not_set_up', 'speech_unavailable', 'speech_limit_reached',
  'transcription_not_set_up', 'transcription_failed', 'model_unavailable',
  'photos_not_set_up', 'guest_not_allowed', 'too_large', 'bad_json',
  'unsupported_audio', 'audio_too_large', 'settle_failed',
];

function fakeInvoke(result) {
  return { functions: { invoke: async (_name, opts) => ({ ...result, _opts: opts }) } };
}

const rows = [];

{
  const call = makeSurveyAgentCaller(null);
  let err;
  try { await call({ action: 'turn' }); } catch (e) { err = e; }
  rows.push({
    id: 'survey-no-key',
    case: 'no supabase / no key',
    copy: err?.message,
    code: err?.code,
    honest: err?.code === 'not_set_up' && /not set up/.test(err?.message),
    kept_work: true,
    note: 'Caller throws not_set_up before any write. Panel shows that text.',
  });
}

{
  const call = makeSurveyAgentCaller(fakeInvoke({
    data: null,
    error: Object.assign(new Error('429'), { context: { status: 429, json: async () => ({ error: 'monthly_cap_reached' }) } }),
  }));
  let err;
  try { await call({ action: 'turn' }); } catch (e) { err = e; }
  rows.push({
    id: 'survey-429-cap',
    case: 'HTTP 429 monthly_cap_reached',
    copy: err?.message,
    code: err?.code,
    honest: err?.code === 'monthly_cap_reached' && /this month/.test(err?.message),
    kept_work: true,
  });
}

{
  const call = makeSurveyAgentCaller(fakeInvoke({
    data: null,
    error: Object.assign(new Error('429'), { context: { status: 429, json: async () => ({ error: 'busy_try_again', retry_after: 20 }) } }),
  }));
  let err;
  try { await call({ action: 'turn' }); } catch (e) { err = e; }
  rows.push({
    id: 'survey-429-busy',
    case: 'HTTP 429 busy_try_again',
    copy: err?.message,
    code: err?.code,
    honest: err?.code === 'busy_try_again' && /busy/.test(err?.message),
    kept_work: true,
    note: 'Panel WAIT_CODES queues the unsent turn; no write yet.',
  });
}

{
  const call = makeSurveyAgentCaller(fakeInvoke({
    data: null,
    error: Object.assign(new Error('429'), { context: { status: 429, json: async () => ({ error: 'speech_limit_reached' }) } }),
  }));
  let err;
  try { await call({ action: 'speak' }); } catch (e) { err = e; }
  rows.push({
    id: 'survey-429-speech',
    case: 'HTTP 429 speech_limit_reached',
    copy: err?.message,
    code: err?.code,
    honest: err?.code === 'speech_limit_reached' && err?.message !== GENERIC,
    kept_work: true,
    note: 'Code is correct; ERROR_TEXT has no line, so the person sees a connection problem.',
  });
}

{
  const call = makeSurveyAgentCaller(fakeInvoke({
    data: null,
    error: Object.assign(new Error('hang'), { context: new TypeError('Failed to fetch') }),
  }));
  const t0 = Date.now();
  let err;
  try { await call({ action: 'transcribe' }); } catch (e) { err = e; }
  rows.push({
    id: 'survey-timeout-as-network',
    case: 'dropped fetch (what a client timeout looks like here)',
    copy: err?.message,
    code: err?.code,
    honest: err?.code === 'network' && /connection/.test(err?.message),
    kept_work: true,
    ms: Date.now() - t0,
    note: 'Timeout is passed to invoke (30s transcribe / 45s turn) but this mock returns at once. Real hang: #2151 client gives up while the server may still bill.',
  });
}

{
  const { bridge, markers } = fakeBridge();
  const box = createSurveyAgentToolbox({ getBridge: () => bridge });
  const before = JSON.stringify(markers.m117.checklistResponses);
  const replies = [
    { message: { content: '', tool_calls: [{ id: 't1', type: 'function', function: { name: 'get_item', arguments: '{not-json' } }] } },
    { message: { content: 'I need a valid item.', tool_calls: [] } },
  ];
  const call = async () => replies.shift();
  const out = await runSurveyAgentTurn({ userText: 'D-117 lock yes', call, toolbox: box });
  rows.push({
    id: 'survey-malformed-tool-json',
    case: 'model tool args are not JSON',
    copy: out.reply,
    honest: true,
    kept_work: JSON.stringify(markers.m117.checklistResponses) === before,
    note: 'Tool result “not valid JSON” goes back to the model. No write. Person sees the follow-up reply, not a crash.',
    replies_to_model: true,
  });
}

{
  const { bridge, markers } = fakeBridge();
  const box = createSurveyAgentToolbox({ getBridge: () => bridge });
  const before = JSON.stringify(markers.m117);
  let n = 0;
  const call = async () => {
    n += 1;
    if (n === 1) {
      return {
        message: {
          content: '',
          tool_calls: [{ id: 't1', type: 'function', function: { name: 'add_note', arguments: '{"item_id":"m117","text":"x"}' } }],
        },
      };
    }
    throw new SurveyAgentError('network');
  };
  let err;
  try {
    await runSurveyAgentTurn({ history: [], userText: 'note x on D-117', call, toolbox: box });
  } catch (e) { err = e; }
  rows.push({
    id: 'survey-fail-after-write',
    case: 'network after a tool already wrote',
    copy: err?.message || surveyAgentErrorText(err?.code),
    code: err?.code,
    honest: Array.isArray(err?.changes) && err.changes.length === 1,
    kept_work: markers.m117.note?.text?.includes('x') === true,
    before_note: JSON.parse(before).note.text,
    after_note: markers.m117.note?.text,
    note: 'History is not updated. The write stays. Panel error card includes Undo for those changes.',
  });
}

const copyGaps = SERVER_CODES.map((code) => ({
  code,
  copy: surveyAgentErrorText(code),
  named: Boolean(NAMED[code]) || surveyAgentErrorText(code) !== GENERIC,
}));

const report = {
  ran: new Date().toISOString(),
  live_key: false,
  rows,
  copy_gaps: copyGaps.filter((g) => !g.named),
  walkthru: {
    no_key: 'paid-ai-guard: “Cloud AI is currently disabled.” Local whisper.cpp still runs.',
    rate_limit: 'paid-ai-guard: “AI rate limit reached. Try again later.” Also “Too many AI jobs are already running.”',
    timeout: 'ai_jobs error_code provider_timeout → UI alert “The provider timed out. Retry in a moment.” Recording is kept; Transcribe stays enabled.',
    malformed_json: 'Gemini/OpenAI bad JSON falls through the chain then buildFallbackMeetingIntelligence (first two sentences). Summary tab does not say the model failed — still #794.',
    generic_fail: 'Stored provider payloads are replaced with “The job failed. Retry or contact support if it continues.” Audio and Nodes are untouched.',
  },
};

mkdirSync(join(here, 'results'), { recursive: true });
writeFileSync(join(here, 'results/failure-modes.json'), JSON.stringify(report, null, 2));

const md = [
  '# Failure modes (mocked, no live key)',
  '',
  'Survey Talk + Walkthru Transcribe/Summary. Does the person see honest copy, and is their drawing/walk kept?',
  '',
  '| id | case | copy | honest? | work kept? |',
  '| --- | --- | --- | --- | --- |',
];
for (const r of rows) {
  md.push(`| ${r.id} | ${r.case} | ${JSON.stringify(r.copy)} | ${r.honest ? 'yes' : 'NO'} | ${r.kept_work ? 'yes' : 'NO'} |`);
}
md.push('', '### Survey error codes with no named line (person sees a connection problem)');
for (const g of report.copy_gaps) md.push(`- \`${g.code}\` → ${g.copy}`);
md.push('', '### Walkthru');
md.push(`- No key: ${report.walkthru.no_key}`);
md.push(`- 429: ${report.walkthru.rate_limit}`);
md.push(`- Timeout: ${report.walkthru.timeout}`);
md.push(`- Malformed JSON: ${report.walkthru.malformed_json}`);
md.push(`- Generic fail: ${report.walkthru.generic_fail}`);
md.push('', 'Timeout of a hanging Survey fetch is still #2151. Silent Walkthru Summary fallback is still #794.');
writeFileSync(join(here, 'results/failure-modes.md'), `${md.join('\n')}\n`);
console.log(md.join('\n'));
