#!/usr/bin/env node
// Watch 4 probe 5: timeout / 429 / bad key simulated locally. No live call.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SurveyAgentError, surveyAgentErrorText, withRetries } from '../../src/agent/surveyAgentClient.js';

const here = dirname(fileURLToPath(import.meta.url));
const WAIT_CODES = new Set(['offline', 'network', 'busy_try_again']);

// Edge transcribe mapping copied from survey-agent/index.ts (settle(0) on !ok).
function surveyEdgeFromProvider({ status, hang }) {
  if (hang) return { http: null, code: 'network', surveySettle: 0, providerMayBill: true, note: 'client 30s timeout; server fetch has no abort (#2151)' };
  if (status === 429) return { http: 429, code: 'busy_try_again', surveySettle: 0, providerMayBill: false, note: 'OpenAI 429 before audio; Survey hold released' };
  if (status === 401) return { http: 502, code: 'transcription_failed', surveySettle: 0, providerMayBill: false, note: 'invalid key → 401 → 502 transcription_failed' };
  return { http: 502, code: 'transcription_failed', surveySettle: 0, providerMayBill: false, note: 'other provider error' };
}

function userSees(code) {
  if (WAIT_CODES.has(code)) {
    return code === 'busy_try_again'
      ? 'Busy for a moment. N messages are waiting and will send shortly. Clip kept.'
      : 'No signal. N messages are waiting and will send when you are back online. Clip kept.';
  }
  return {
    chat: surveyAgentErrorText(code),
    clip: 'dropped (return ""). Entry becomes "Voice message (could not hear it)".',
  };
}

async function runSurveyCase(name, provider) {
  const edge = surveyEdgeFromProvider(provider);
  let posts = 0;
  const wait = async () => {};
  const call = withRetries(async () => {
    posts += 1;
    throw new SurveyAgentError(edge.code, { retryAfter: edge.code === 'busy_try_again' ? 7 : null });
  }, { wait });
  let thrown = null;
  try {
    await call({ action: 'transcribe' });
  } catch (err) {
    thrown = { code: err.code, message: err.message };
  }
  const kept = WAIT_CODES.has(thrown?.code);
  return {
    case: name,
    product: 'Survey transcribe',
    provider,
    edge,
    client_posts: posts,
    thrown,
    user_sees: userSees(thrown?.code),
    clip_kept: kept,
    survey_credit_billed: 0,
    openai_posts_if_live: posts,
    double_bill_risk: edge.providerMayBill && posts > 1,
  };
}

// Walkthru: one fetchBillableProvider, settle(spent) in finally. spent stays 0 on !ok/throw
// unless the optional timing pass timed out (timingSpent assumed billed).
function walkthruCase(name, provider) {
  const timingOff = true;
  let spent = 0;
  let timingSpent = 0;
  let reason = '';
  let errorCode = 'unknown';
  if (provider.hang) {
    reason = 'Billable provider request timed out.';
    spent = 0;
    if (!timingOff) timingSpent = 1; // product comment: timed-out timing pass still settled
  } else if (provider.status === 429) {
    reason = 'Rate limit reached.';
    spent = 0;
  } else if (provider.status === 401) {
    reason = 'Incorrect API key provided: sk-***';
    spent = 0;
  }
  // transcription-job-worker failJob uses errorCode "unknown" (does not call normalizeProviderFailure).
  const userMessage = 'The job failed. Retry or contact support if it continues.';
  const normalizeWould = provider.hang
    ? 'unknown (no status)'
    : provider.status === 429
      ? 'provider_rate_limited (auto-retry up to 3)'
      : provider.status === 401
        ? 'provider_not_configured (manual retry)'
        : 'unknown';
  return {
    case: name,
    product: 'Walkthru OpenAI STT',
    provider,
    walkthru_settle_usd: 0,
    timing_pass: 'off (default)',
    timingSpent,
    spent,
    raw_reason: reason,
    stored_errorCode: errorCode,
    user_sees: userMessage,
    recording_kept: true,
    transcript_written: false,
    auto_retry: false,
    manual_retry: true,
    cache_reuse_on_retry: 'only if a prior attempt already had provider text (#626); timeout/401 have none',
    if_normalizeProviderFailure: normalizeWould,
    double_bill_risk: provider.hang,
  };
}

const survey = [];
const walkthu = [];
for (const row of [
  ['timeout', { hang: true }],
  ['429', { status: 429 }],
  ['bad key', { status: 401 }],
]) {
  survey.push(await runSurveyCase(row[0], row[1]));
  walkthu.push(walkthruCase(row[0], row[1]));
}

const payload = {
  when: new Date().toISOString(),
  spend_usd: 0,
  note: 'No live OpenAI. Drove product withRetries + copied edge/Walkthru settle rules.',
  survey,
  walkthu,
  issue_2231: {
    survey: 'withRetries re-POSTs transcribe on network/429/transcription_failed (3 attempts). No SHA. Timeout: server may still settle the first in-flight call (#2151) AND the retries. 429/401: settle(0) so Survey credit is not billed; OpenAI 401/429 typically not billed.',
    walkthu: 'one POST. settle(spent) in finally; spent=0 on fail. Timeout may still be billed by OpenAI; Walkthru credit 0 unless timing pass was on. Retry of a timeout is a new POST (no cached words).',
  },
};
writeFileSync(join(here, 'results/watch4-failures.json'), JSON.stringify(payload, null, 2));
for (const s of survey) {
  console.log(`Survey ${s.case}: posts=${s.client_posts} code=${s.thrown?.code} kept=${s.clip_kept} double=${s.double_bill_risk} msg=${JSON.stringify(s.user_sees)}`);
}
for (const w of walkthu) {
  console.log(`Walkthru ${w.case}: settle=${w.spent} user=${w.user_sees} recording_kept=${w.recording_kept} double=${w.double_bill_risk}`);
}
