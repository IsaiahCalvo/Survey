#!/usr/bin/env node
// Watch 3 probe 8 — can a user/admin see AI spend; does the app stop at a cap.
// Spend $0. No live model. Local stack down.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { usageWarning, surveyAgentErrorText } from '../../src/agent/surveyAgentClient.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'results');
mkdirSync(outDir, { recursive: true });

const surveyAgent = readFileSync(join(here, '../../supabase/functions/survey-agent/index.ts'), 'utf8');
const account = readFileSync(join(here, '../../src/components/AccountSettings.jsx'), 'utf8');
const usageUi = readFileSync(join(here, '../../src/components/UsageIndicator.jsx'), 'utf8');
const panel = readFileSync(join(here, '../../src/components/SurveyAgentPanel.jsx'), 'utf8');
const walkGuard = readFileSync('/agent/repos/Walkthu/apps/web/src/lib/paid-ai-guard.ts', 'utf8');
const walkPlan = readFileSync('/agent/repos/Walkthu/apps/web/src/components/upload/home/settings-plan-picker-model.ts', 'utf8');
const walkJob = readFileSync('/agent/repos/Walkthu/apps/web/src/lib/ai-job-lifecycle.ts', 'utf8');
const walkCredit = readFileSync('/agent/repos/Walkthu/apps/web/src/lib/openai-transcription-provider.ts', 'utf8');

const has = (src, re) => re.test(src);

const warningRows = [
  { left: { requests: 2000, cost_share: 0.9 }, text: usageWarning({ requests: 2000, cost_share: 0.9 }) },
  { left: { requests: 40, cost_share: 0.9 }, text: usageWarning({ requests: 40, cost_share: 0.9 }) },
  { left: { requests: 2000, cost_share: 0.05 }, text: usageWarning({ requests: 2000, cost_share: 0.05 }) },
  { left: { requests: 0, cost_share: 0.5 }, text: usageWarning({ requests: 0, cost_share: 0.5 }) },
  { left: { requests: 2000, cost_share: 1 }, text: usageWarning({ requests: 2000, cost_share: 1 }) },
];

const findings = {
  survey_usage_tab_is_storage: usageUi.includes('projects/documents') && !/Survey agent|cost_share|Talk/.test(usageUi),
  survey_privacy_shows_requests_not_dollars: account.includes('requests and') && account.includes('% of your monthly allowance') && !account.includes('cost_micros') && !/\$/.test(account.slice(account.indexOf('data-agent-allowance'), account.indexOf('data-agent-allowance') + 500)),
  survey_chat_warns_late: panel.includes('usageWarning(usageLeft)'),
  survey_stops_over_cap: surveyAgent.includes("error: 'monthly_cap_reached'") && surveyAgent.includes('over_cap'),
  survey_stops_credit: surveyAgent.includes('credit_used_up') || surveyAgent.includes("error: 'credit_used_up'"),
  survey_default_cap_openai_200: surveyAgent.includes("onOpenAi() ? 200 : 5"),
  survey_request_cap_3000: surveyAgent.includes('SURVEY_AGENT_MONTHLY_REQUEST_CAP', 3000) || surveyAgent.includes('3000'),
  walkthru_plan_copy_vague: walkPlan.includes('usage limits depend on account configuration'),
  walkthru_quota_copy: walkJob.includes('Your quota has been reached.'),
  walkthru_credit_copy: walkCredit.includes("This month's AI allowance is used up."),
  walkthru_3h_day: walkGuard.includes('3 * 60 * 60'),
  walkthru_no_dollar_cap_in_guard: !/50|150/.test(walkGuard.slice(0, 80)) && !walkGuard.includes('MAX_USD') && !walkGuard.includes('pocket'),
};

const dollarInUsageTab = /\$|AI spend|Talk|Live|transcri/i.test(usageUi);
const walkthruSettingsHasHours = /hours left|minutes left|remaining.*transcri|STT/i.test(walkPlan);

const rows = [
  {
    who: 'Survey user — Subscription → Usage',
    sees: 'Projects / documents / storage bars only',
    dollars: 'no',
    stops: 'n/a (not AI)',
    note: 'UsageIndicator is plan limits, not Talk.',
  },
  {
    who: 'Survey user — Account → Privacy → Survey agent',
    sees: 'Remaining requests + % of monthly allowance',
    dollars: 'no',
    stops: 'yes, at 0 requests or 0% (status over_cap)',
    note: 'Fetched only on Privacy tab. No $ spent, no Live hold. Groq % stays 100% (#2210).',
  },
  {
    who: 'Survey user — Talk chat',
    sees: warningRows[0].text === null ? 'nothing until ≤100 requests or ≤10% left' : warningRows[0].text,
    dollars: 'no',
    stops: `yes: "${surveyAgentErrorText('monthly_cap_reached')}" / "${surveyAgentErrorText('credit_used_up')}"`,
    note: 'Live $1.50 holds still count on OpenAI (#2195) with no $ in the chip.',
  },
  {
    who: 'Survey admin / org',
    sees: 'no in-app AI spend board',
    dollars: 'no',
    stops: 'per-user caps only',
    note: 'survey_agent_usage is per user_id. No company rollup in UI.',
  },
  {
    who: 'Walkthru user — Settings / plan picker',
    sees: '“usage limits depend on account configuration”',
    dollars: 'no',
    stops: 'not shown in advance',
    note: walkthruSettingsHasHours ? 'has remaining hours' : 'no remaining STT hours or notes chars.',
  },
  {
    who: 'Walkthru user — after Transcribe fails',
    sees: '“Your quota has been reached.” / “This month\'s AI allowance is used up.”',
    dollars: 'no',
    stops: 'yes: paid-ai-guard 2 active / 8 per hour / 3 h STT per day; notes 120k / 300k day; monthly credit hold',
    note: 'No $50 pocket (#843). Fail-loop can skip daily seconds (#839).',
  },
  {
    who: 'Walkthru admin / Enterprise',
    sees: 'plan copy: “dynamic AI usage metered separately”',
    dollars: 'Stripe usage events, not an in-app $ meter',
    stops: 'contract, not the $50 pocket',
    note: 'billing_usage_events exist; no settings row for remaining minutes.',
  },
];

const md = [];
md.push('# Watch 3 probe 8 — usage metering UI');
md.push('');
md.push('Spend **$0**. No live model. Local stack down. Drove `usageWarning` and read the settings/chat copy.');
md.push('');
md.push('| who | what they see | $ spent? | app stop at a cap? | note |');
md.push('| --- | --- | --- | --- | --- |');
for (const r of rows) {
  md.push(`| ${r.who} | ${r.sees} | ${r.dollars} | ${r.stops} | ${r.note} |`);
}
md.push('');
md.push('## Chat warning thresholds (Survey `usageWarning`)');
md.push('');
for (const w of warningRows) {
  md.push(`- requests ${w.left.requests}, cost_share ${w.left.cost_share} → ${w.text == null ? '*(silent)*' : `"${w.text}"`}`);
}
md.push('');
md.push('## Caps that actually stop a call');
md.push('');
md.push('- Survey: `SURVEY_AGENT_MONTHLY_CAP_USD` default **$200 OpenAI / $5 Groq**, plus **3000 requests**. Shared `ai_credit` → `credit_used_up`. Live hold $1.50 each.');
md.push('- Walkthru: 2 in-flight jobs, 8/hour, **3 h cloud STT / day**, notes 120k / 300k day, TTS 50k day. Monthly provider credit. **No dollar pocket** matching $50 (#843).');
md.push('');
md.push('## Takeaway');
md.push('');
md.push('- Survey **does** stop Talk at the monthly cap. The person never sees **dollars**. Subscription → Usage is storage, not AI. Privacy shows requests/%, and the chat is silent until 10% or 100 requests left.');
md.push('- Walkthru **does** stop Transcribe on job/hour/day guards and on the monthly credit. Settings never show remaining hours. Failure copy is generic. The $50 pocket is not a product cap.');
md.push(`- Usage tab dollar/AI strings present: **${dollarInUsageTab}**.`);
md.push('');

writeFileSync(join(outDir, 'watch3-metering.md'), md.join('\n'));
writeFileSync(join(outDir, 'watch3-metering.json'), JSON.stringify({
  ran: new Date().toISOString(),
  spend_usd: 0,
  findings,
  warningRows,
  rows,
  dollarInUsageTab,
  walkthruSettingsHasHours,
}, null, 2));

writeFileSync(join(outDir, 'watch3-metering.html'), `<!doctype html><meta charset="utf-8">
<title>Watch 3 usage metering UI</title>
<style>
  body { font: 14px/1.4 ui-sans-serif, system-ui; background:#111; color:#eee; padding:22px; max-width:1100px; }
  table { border-collapse: collapse; width:100%; font-size:12px; }
  th,td { border:1px solid #444; padding:6px 8px; vertical-align:top; }
  th { background:#222; text-align:left; }
  .no { color:#ff6b8a; } .ok { color:#7dce7d; }
  h1 { font-size:20px; margin:0 0 8px; }
</style>
<h1>AI spend visibility and caps</h1>
<p>Watch 3 probe 8 · spend <b>$0</b> · local stack down</p>
<p>Survey stops Talk at a monthly cap but never shows <b>dollars</b>. Walkthru stops Transcribe on job/hour/day guards; settings never show remaining hours. Neither $150 / $50 pocket is an in-app meter.</p>
<table>
<tr><th>who</th><th>sees</th><th>$</th><th>stops?</th></tr>
${rows.map((r) => `<tr><td>${r.who}</td><td>${r.sees}</td><td class="${r.dollars === 'no' ? 'no' : ''}">${r.dollars}</td><td>${r.stops}</td></tr>`).join('\n')}
</table>
`);

console.log(md.join('\n'));
console.log('findings', findings);
