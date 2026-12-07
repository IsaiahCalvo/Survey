#!/usr/bin/env node
// (c) Timeout, retry cap, per-user rate limit on every product OpenAI call.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const surveyRoot = join(here, '../..');
const walkRoot = '/agent/repos/Walkthu';

function read(root, rel) {
  return readFileSync(join(root, rel), 'utf8');
}

const agent = read(surveyRoot, 'supabase/functions/survey-agent/index.ts');
const client = read(surveyRoot, 'src/agent/surveyAgentClient.js');
const burst = read(surveyRoot, 'supabase/migrations/20261022010100_paid_call_burst_limits.sql');
const openaiStt = read(walkRoot, 'apps/web/src/lib/openai-transcription-provider.ts');
const notes = read(walkRoot, 'apps/web/src/lib/meeting-intelligence-server.ts');
const billable = read(walkRoot, 'apps/web/src/lib/billable-provider-fetch.ts');
const tts = read(walkRoot, 'apps/web/src/app/actions/tts-actions.ts');

function hasAbort(src, around) {
  const i = src.indexOf(around);
  if (i < 0) return { found: false, abort: false };
  const window = src.slice(i, i + 400);
  return { found: true, abort: /AbortSignal|timeoutMs|signal:/.test(window) };
}

const sites = [
  {
    app: 'Survey',
    site: 'turn',
    file: 'supabase/functions/survey-agent/index.ts:679',
    fetch: hasAbort(agent, "fetch(`${provider.baseUrl}/chat/completions`"),
    client_timeout_ms: 45_000,
    server_fetch_timeout: false,
    retry_cap: 'client withRetries delays [1000,3000] → 3 attempts; edge model chain + one 429 wait',
    per_user_rate: 'reserve_survey_agent_request: 3000/mo, $ cap, 20/min',
    missing: ['server AbortSignal on OpenAI fetch'],
    already: ['#2151 (filed on transcribe; same hole)', '#2231 retries'],
  },
  {
    app: 'Survey',
    site: 'transcribe',
    file: 'supabase/functions/survey-agent/index.ts:548',
    fetch: hasAbort(agent, 'fetch(t.url, { method: \'POST\''),
    client_timeout_ms: 30_000,
    server_fetch_timeout: false,
    retry_cap: 'client 3 attempts',
    per_user_rate: 'same reserve 20/min + monthly',
    missing: ['server AbortSignal'],
    already: ['#2151'],
  },
  {
    app: 'Survey',
    site: 'look',
    file: 'supabase/functions/survey-agent/index.ts:804',
    fetch: hasAbort(agent, 'fetch(`${v.baseUrl}/chat/completions`'),
    client_timeout_ms: 45_000,
    server_fetch_timeout: false,
    retry_cap: 'client 3 attempts',
    per_user_rate: 'same reserve',
    missing: ['server AbortSignal'],
    already: ['#2151 same hole', '#2231'],
  },
  {
    app: 'Survey',
    site: 'speak',
    file: 'supabase/functions/survey-agent/index.ts:491',
    fetch: hasAbort(agent, 'fetch(v.url, {'),
    client_timeout_ms: 20_000,
    server_fetch_timeout: false,
    retry_cap: 'client 3 attempts',
    per_user_rate: 'same reserve',
    missing: ['server AbortSignal'],
    already: ['#2151 same hole', '#2231'],
  },
  {
    app: 'Survey',
    site: 'live client_secrets',
    file: 'supabase/functions/survey-agent/index.ts:602',
    fetch: hasAbort(agent, 'fetch(`${live.base}/realtime/client_secrets`'),
    client_timeout_ms: 20_000,
    server_fetch_timeout: false,
    retry_cap: 'client live not in TRANSIENT retry set for mint? withRetries wraps all panel calls',
    per_user_rate: 'same reserve + $1.50 hold',
    missing: ['server AbortSignal'],
    already: ['#2151 same hole', '#2195 hold'],
  },
  {
    app: 'Survey',
    site: 'live nested transcribe',
    file: 'supabase/functions/_shared/surveyAgentLive.js:86',
    fetch: { found: true, abort: false },
    client_timeout_ms: null,
    server_fetch_timeout: false,
    retry_cap: 'session maxSeconds; no separate retry',
    per_user_rate: 'tied to Live hold',
    missing: ['independent abort; drops with Live'],
    already: ['#2122 dual bill', '#2195'],
  },
  {
    app: 'Walkthru',
    site: 'STT gpt-transcribe',
    file: 'apps/web/src/lib/openai-transcription-provider.ts:113',
    fetch: { found: true, abort: /timeoutMs/.test(openaiStt) && /fetchBillableProvider/.test(billable) },
    client_timeout_ms: 5 * 60 * 1000,
    server_fetch_timeout: true,
    retry_cap: 'ai_jobs max_attempts 3',
    per_user_rate: '2 active, 8 jobs/hour, 3 h/day successful seconds',
    missing: ['3 h/day counts successes only'],
    already: ['#839', '#843'],
  },
  {
    app: 'Walkthru',
    site: 'STT diarize (off)',
    file: 'apps/web/src/lib/openai-transcription-provider.ts:131',
    fetch: { found: true, abort: true },
    client_timeout_ms: 150_000,
    server_fetch_timeout: true,
    retry_cap: 'same job 3',
    per_user_rate: 'same',
    missing: [],
    already: ['#766 dual-pass cost'],
  },
  {
    app: 'Walkthru',
    site: 'Summary OpenAI',
    file: 'apps/web/src/lib/meeting-intelligence-server.ts:233',
    fetch: { found: true, abort: /timeoutMs/.test(notes.slice(notes.indexOf('tryCloudOpenAi'), notes.indexOf('tryCloudOpenAi') + 2500)) },
    client_timeout_ms: 60_000,
    server_fetch_timeout: true,
    retry_cap: 'notes job max_attempts 3',
    per_user_rate: '120k chars/request, 300k/day',
    missing: [],
    already: [],
  },
  {
    app: 'Walkthru',
    site: 'Summary Ollama (not OpenAI)',
    file: 'apps/web/src/lib/meeting-intelligence-server.ts tryLocalOllama',
    fetch: { found: true, abort: /timeout/.test((notes.match(/tryLocalOllama[\s\S]{0,800}/) || [''])[0]) },
    client_timeout_ms: null,
    server_fetch_timeout: false,
    retry_cap: 'job 3',
    per_user_rate: 'n/a (local)',
    missing: ['AbortSignal on Ollama fetch'],
    already: ['#797'],
  },
  {
    app: 'Walkthru',
    site: 'TTS enqueue',
    file: 'apps/web/src/app/actions/tts-actions.ts:80',
    fetch: { found: /openai/i.test(tts), abort: !/api\.openai\.com/.test(tts) },
    client_timeout_ms: null,
    server_fetch_timeout: null,
    retry_cap: 'job status retrying; no product POST to api.openai.com',
    per_user_rate: '5k chars/request, 50k/day (if a worker existed)',
    missing: [],
    already: [],
  },
];

const burstHas20 = /minute_requests < 20/.test(burst);
const clientRetry = /delays = \[1000, 3000\]/.test(client);
const clientTimeouts = {
  turn: /turn: 45_000/.test(client),
  transcribe: /transcribe: 30_000/.test(client),
  speak: /speak: 20_000/.test(client),
  look: /look: 45_000/.test(client),
  live: /live: 20_000/.test(client),
};

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  checks: { burstHas20, clientRetry, clientTimeouts, billableHasDeadline: /PROVIDER_TIMEOUT_MESSAGE/.test(billable) },
  sites,
  new_issues: [],
  comments: [
    'Survey #2151 — same missing AbortSignal on turn/look/speak/live fetch, not only transcribe',
    'Survey #2231 — retry cap exists (3) but no SHA; hung fetch + retry still double-bills',
    'Walkthu #797 — Ollama still has no timeout (not OpenAI)',
    'Walkthu #839 — 3 h/day still successes only',
  ],
};

writeFileSync(join(here, 'results/watch4-guards.json'), JSON.stringify(payload, null, 2));

const md = [
  '# Watch 4 (c) — timeout / retry cap / per-user rate limit',
  '',
  `${payload.when}. Spend **$0**. Product files on Survey \`main\` + Walkthu \`master\`. No new issue: every hole already has a ticket.`,
  '',
  '| App | Site | Client timeout | Server fetch abort | Retry cap | Per-user rate | Missing | Already filed |',
  '| --- | --- | --- | --- | --- | --- | --- | --- |',
];
for (const s of sites) {
  md.push(`| ${s.app} | ${s.site} | ${s.client_timeout_ms ?? '—'} | ${s.server_fetch_timeout ? 'yes' : '**no**'} | ${s.retry_cap} | ${s.per_user_rate} | ${s.missing.join('; ') || '—'} | ${s.already.join(', ') || '—'} |`);
}
md.push('');
md.push(`Burst SQL 20/min: **${burstHas20}**. Client \`withRetries\` 1s+3s: **${clientRetry}**. Walkthru \`fetchBillableProvider\` deadline: **${payload.checks.billableHasDeadline}**.`);
md.push('');
md.push('Survey’s five OpenAI `fetch()` calls still have no `AbortSignal`. The browser stops at 20–45 s; the edge call can finish and bill, then `withRetries` sends the same bytes (#2151 + #2231). Walkthru OpenAI STT/notes already abort. Ollama notes still hang (#797). Failed Walkthru jobs skip the 3 h/day cap (#839).');
writeFileSync(join(here, 'results/watch4-guards.md'), md.join('\n'));
console.log(JSON.stringify({ burstHas20, clientRetry, missing: sites.filter((s) => s.missing.length).map((s) => `${s.app}:${s.site}`) }));
