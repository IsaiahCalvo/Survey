#!/usr/bin/env node
// scripts/backend-alerts.mjs — hourly backend abuse and error check
// (.github/workflows/backend-alerts.yml). Reads production's logs through the
// Supabase Management API and prints a Markdown list of problems, or nothing:
//   - failed sign-ins (password / refresh token refused) in the last hour
//   - 5xx answers from edge functions in the last hour
//   - voice agent calls in the last 24 hours, against the Groq free tier's
//     1,000 requests a day for openai/gpt-oss-120b
//   - crash spikes from Survey's and Walkthru's client_errors tables: a crash
//     not seen in the 7 days before that happened 10+ times in the last hour,
//     or any crash 100+ times in the last hour
//   - plan quotas at 80%, against the limits of the Supabase plan we are on:
//     database size, stored files, traffic out (estimated), monthly active
//     users, edge function calls, and Groq's free daily caps per voice-agent
//     model (QUOTAS and FREE_PLAN_QUOTAS below)
//   - billing (KAL-447): any stripe-webhook server error in the last hour, a
//     run of refused webhooks (signing secret or endpoint drift), and paid
//     plans the database thinks are live although Stripe should have renewed
//     or ended them days ago (a missed webhook strands a payer or gives away Pro)
//   - Cloudflare R2 bytes and operations (public.r2_usage_daily /
//     pdf_r2_copies) at 80% of pdf-file-url's own cap, which is Survey's share
//     of 80% of R2's free tier (shared with Walkthru and Plot on one Cloudflare
//     account): a warning well before the app falls back to Supabase
// Prints counts and function names only, plus crash messages, which the
// browser already scrubbed (crashReporter.js): CI logs on this repo are public.
//
//   SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_ID=… node scripts/backend-alerts.mjs [--out problems.md]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const THRESHOLDS = Object.freeze({
  failedSignInsPerHour: 30,
  edge5xxPerHour: 5,
  groqRequestsPerDay: 800, // 80% of Groq's free 1,000 a day
  // Any 5xx is our own write or Stripe read failing on a real event. 4xx can
  // be bots poking the public endpoint, so only a run of them counts: a wrong
  // signing secret fails every event, and Stripe keeps resending.
  stripeWebhook5xxPerHour: 1,
  stripeWebhook4xxPerHour: 3,
  newCrashPerHour: 10,
  anyCrashPerHour: 100,
});

export const QUERIES = Object.freeze({
  failedSignIns: `select count() as n from logs where source = 'edge_logs'
    and log_attributes['request.method'] = 'POST'
    and log_attributes['request.path'] like '/auth/v1/token%'
    and toInt32OrZero(log_attributes['response.status_code']) in (400, 401, 422, 429)`,
  edge5xx: `select splitByChar('/', log_attributes['request.pathname'])[4] as fn, count() as n
    from logs where source = 'function_edge_logs'
    and toInt32OrZero(log_attributes['response.status_code']) >= 500
    group by fn order by n desc limit 10`,
  functionCalls: `select count() as n from logs where source = 'function_edge_logs'`,
  // Traffic out through the API gateway. File answers log their size; data and
  // sign-in answers don't, so those are counted and sized by API_ANSWER_BYTES.
  // A HEAD answer logs the file's length but sends no body (Home thumbnails
  // start each PDF with one), so it is left out (KAL-1032).
  trafficOut: `select sumIf(toInt64OrZero(log_attributes['response.headers.content_length']),
        log_attributes['request.method'] != 'HEAD') as file_bytes,
      countIf(log_attributes['request.path'] not like '/storage/%') as api_calls
    from logs where source = 'edge_logs'`,
  stripeWebhookErrors: `select countIf(toInt32OrZero(log_attributes['response.status_code']) >= 500) as server,
      countIf(toInt32OrZero(log_attributes['response.status_code']) between 400 and 499) as refused
    from logs where source = 'function_edge_logs'
    and log_attributes['request.pathname'] like '/functions/v1/stripe-webhook%'`,
  agentCalls: `select count() as n from logs where source = 'function_edge_logs'
    and log_attributes['request.pathname'] like '/functions/v1/survey-agent%'
    and log_attributes['request.method'] = 'POST'
    and toInt32OrZero(log_attributes['response.status_code']) = 200`,
});

// Database query (not logs): crash groups from the last hour, with whether
// the same kind + message showed up in the 7 days before it.
// Walkthru's crashes sit in their own schema of the same database; its own
// hourly check watched the old, paused project (KAL-978). ResizeObserver
// notices are browser chatter, not crashes (src/utils/crashLog.js).
export const CRASH_SPIKE_SQL = `with crashes as (
    select 'Survey' as app, kind, message, repeats, platform, build, received_at from public.client_errors
    union all
    select 'Walkthru', kind, message, repeats, platform, build, received_at from walkthru.client_errors
    where message not like 'ResizeObserver loop %'),
  recent as (
    select app, kind, left(message, 160) as message, sum(repeats)::int as times,
      string_agg(distinct coalesce(platform, '?'), ', ') as platforms,
      max(build) as build
    from crashes where received_at > now() - interval '1 hour'
    group by 1, 2, 3
    having sum(repeats) >= ${THRESHOLDS.newCrashPerHour}),
  marked as (
    select r.*, exists (
        select 1 from crashes o
        where o.app = r.app and o.kind = r.kind and left(o.message, 160) = r.message
          and o.received_at <= now() - interval '1 hour'
          and o.received_at > now() - interval '7 days') as seen_before
    from recent r)
  -- Keep only groups that pass a threshold before the limit, so busy known
  -- crashes can't push a new one out of the list.
  select * from marked
  where not seen_before or times >= ${THRESHOLDS.anyCrashPerHour}
  order by times desc limit 20`;

// Paid plans out of step with Stripe, counted (never listed: CI logs are
// public). A live paid plan gets a new period from Stripe at every renewal
// (customer.subscription.updated), so one still "active" two days past its
// period end means that event never landed. A paid tier with status
// canceled means the deletion was only half written.
export const BILLING_DRIFT_SQL = `select
  count(*) filter (where stripe_subscription_id is not null
    and status in ('active', 'trialing')
    and current_period_end < now() - interval '2 days') as stale_paid,
  count(*) filter (where status = 'canceled') as canceled_paid
  from public.user_subscriptions where tier <> 'free'`;

// What the plan includes, and what going past it costs. Supabase: Pro plan
// (supabase.com/pricing, 2026-10-21). Groq: free tier per model per day
// (console.groq.com/docs/rate-limits, 2026-10-21). Alert at QUOTA_ALERT_AT.
export const QUOTA_ALERT_AT = 0.8;
const GB = 1024 ** 3;

// Checked against Supabase's own daily figures for 2026-12-18, 22 and 23: the
// estimate landed within 10% each day (an answer was 1.4 to 3.2 KB).
const API_ANSWER_BYTES = 2_500;
// The database backup pulls 62 MB three nights a week straight from the
// database, which the gateway's logs don't show.
const BACKUP_BYTES_PER_MONTH = 0.8e9;

export const QUOTAS = Object.freeze({
  databaseBytes: { label: 'Database size', limit: 8 * GB, bytes: true, over: '$0.125 per GB a month past 8 GB' },
  storageBytes: { label: 'Stored files', limit: 100 * GB, bytes: true, over: '$0.021 per GB a month past 100 GB' },
  egressBytesPerMonth: { label: 'Traffic out (egress, a month at the pace of the last 24 hours)', limit: 250 * GB, bytes: true, over: '$0.09 per GB past 250 GB a month' },
  monthlyActiveUsers: { label: 'Monthly active users', limit: 100_000, over: '$0.00325 per user past 100,000' },
  functionCallsPerMonth: { label: 'Edge function calls (estimated from the last 24 hours)', limit: 2_000_000, over: '$2 per million past 2 million a month' },
  groqTurnRequests: { label: 'Voice agent replies today (gpt-oss-120b)', limit: 1_000, over: 'Groq Developer plan, $0.15 in / $0.60 out per million tokens' },
  groqTurnTokens: { label: 'Voice agent reply tokens today (gpt-oss-120b)', limit: 200_000, over: 'Groq Developer plan, $0.15 in / $0.60 out per million tokens' },
  groqTranscribeRequests: { label: 'Voice agent listening today (whisper-large-v3-turbo)', limit: 2_000, over: 'Groq Developer plan, about $0.04 per audio hour' },
  groqTranscribeSeconds: { label: 'Voice agent audio seconds today (whisper-large-v3-turbo)', limit: 28_800, over: 'Groq Developer plan, about $0.04 per audio hour' },
  groqSpeakRequests: { label: 'Voice agent spoken replies today (orpheus)', limit: 100, over: 'Groq Developer plan, about $22 per million characters' },
  groqSpeakTokens: { label: 'Voice agent spoken-reply tokens today (orpheus)', limit: 3_600, over: 'Groq Developer plan, about $22 per million characters' },
  // Cloudflare R2 (docs/PDF-R2.md). The limits are Survey's own hard stop,
  // Survey's share of 80% of R2's account-wide free tier, which Walkthru and
  // Plot share (public.r2_limits()); past it PDFs open from Supabase again.
  r2StoredBytes: { label: 'Cloudflare R2 PDF copies (Survey stops copying here, its 5 GB share of the free 10 GB)', limit: 5e9, bytes: true, decimal: true, over: 'nothing: opens fall back to Supabase; R2 would charge $0.015 per GB a month past 10 GB' },
  r2ClassAOps: { label: 'Cloudflare R2 writes, last 31 days (Survey stops here, its 500,000 share of the free 1M)', limit: 500_000, over: 'nothing: opens fall back to Supabase; R2 would charge $4.50 per million past 1M' },
  r2ClassBOps: { label: 'Cloudflare R2 reads, last 31 days (Survey stops here, its 5M share of the free 10M)', limit: 5_000_000, over: 'nothing: opens fall back to Supabase; R2 would charge $0.36 per million past 10M' },
});

// Supabase's Free plan (supabase.com/pricing, 2026-12-23). Past these it
// charges nothing: it refuses every call from all three apps until the next
// billing month, as it did on 2026-09-25 (KAL-980).
const FREE_OVER = 'Supabase can block Survey, Walkthru and Plot until the next billing month. Find what is downloading and stop it';
export const FREE_PLAN_QUOTAS = Object.freeze({
  ...QUOTAS,
  databaseBytes: { ...QUOTAS.databaseBytes, limit: 0.5 * GB, over: 'the database turns read-only' },
  storageBytes: { ...QUOTAS.storageBytes, limit: GB, over: FREE_OVER },
  egressBytesPerMonth: { ...QUOTAS.egressBytesPerMonth, limit: 5 * GB, over: FREE_OVER },
  monthlyActiveUsers: { ...QUOTAS.monthlyActiveUsers, limit: 50_000, over: FREE_OVER },
  functionCallsPerMonth: { ...QUOTAS.functionCallsPerMonth, limit: 500_000, over: FREE_OVER },
});

/** The limits of the Supabase plan we are on. An unknown plan gets the tighter ones. */
export const quotasFor = (plan) => (['pro', 'team', 'enterprise'].includes(plan) ? QUOTAS : FREE_PLAN_QUOTAS);

const formatAmount = (value, quota) => (quota.bytes
  ? `${(value / (quota.decimal ? 1e9 : GB)).toFixed(value >= 10 * GB ? 0 : 2)} GB`
  : Math.round(value).toLocaleString('en-US'));

/** One line per quota at or past QUOTA_ALERT_AT of its limit. */
export function quotaProblemsFrom(usage, quotas = QUOTAS) {
  const problems = [];
  for (const [key, quota] of Object.entries(quotas)) {
    const value = Number(usage[key]);
    if (!Number.isFinite(value) || value < quota.limit * QUOTA_ALERT_AT) continue;
    const share = Math.round((value / quota.limit) * 100);
    problems.push(`- ${quota.label}: ${formatAmount(value, quota)} of ${formatAmount(quota.limit, quota)} (${share}%). Past it: ${quota.over}.`);
  }
  return problems;
}

// Database side of the quotas. Monthly active users: anyone who signed in or
// refreshed a session this calendar month (Supabase counts per billing cycle).
export const QUOTA_SQL = `select pg_database_size(current_database()) as database_bytes,
  (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects) as storage_bytes,
  (select count(*) from auth.users u where u.last_sign_in_at >= date_trunc('month', now())
     or exists (select 1 from auth.sessions s where s.user_id = u.id
       and coalesce(s.refreshed_at, s.updated_at, s.created_at) >= date_trunc('month', now()))) as monthly_active_users`;

// R2's free-tier ledger (migration 20261028090000), the window r2_reserve uses.
export const R2_USAGE_SQL = `select
  (select coalesce(sum(size), 0) from public.pdf_r2_copies) as stored_bytes,
  (select coalesce(sum(class_a), 0) from public.r2_usage_daily where day > (now() at time zone 'utc')::date - 31) as class_a,
  (select coalesce(sum(class_b), 0) from public.r2_usage_daily where day > (now() at time zone 'utc')::date - 31) as class_b`;

export const GROQ_DAILY_SQL = `select kind, requests, tokens, audio_seconds from public.survey_agent_daily_usage
  where day = (now() at time zone 'utc')::date`;

/** Quota usage from the raw query answers; per-day counts become a month. */
export function quotaUsageFrom({ database, traffic = null, functionCalls24h = 0, groqDaily = [], r2 = null }) {
  const egress24h = Number(traffic?.file_bytes || 0) + Number(traffic?.api_calls || 0) * API_ANSWER_BYTES;
  const groq = Object.fromEntries(groqDaily.map((row) => [row.kind, row]));
  return {
    databaseBytes: Number(database?.database_bytes || 0),
    storageBytes: Number(database?.storage_bytes || 0),
    monthlyActiveUsers: Number(database?.monthly_active_users || 0),
    egressBytesPerMonth: egress24h * 30 + BACKUP_BYTES_PER_MONTH,
    functionCallsPerMonth: Number(functionCalls24h) * 30,
    groqTurnRequests: Number(groq.turn?.requests || 0),
    groqTurnTokens: Number(groq.turn?.tokens || 0),
    groqTranscribeRequests: Number(groq.transcribe?.requests || 0),
    groqTranscribeSeconds: Number(groq.transcribe?.audio_seconds || 0),
    groqSpeakRequests: Number(groq.speak?.requests || 0),
    // speak records characters; about 4 make a token.
    groqSpeakTokens: Number(groq.speak?.tokens || 0) / 4,
    r2StoredBytes: Number(r2?.stored_bytes || 0),
    r2ClassAOps: Number(r2?.class_a || 0),
    r2ClassBOps: Number(r2?.class_b || 0),
  };
}

/** Problems as Markdown bullet lines, given the counts the queries returned. */
export function problemsFrom({ failedSignIns, edge5xx, agentCalls, crashGroups = [], stripeWebhook = null, billingDrift = null }, limits = THRESHOLDS) {
  const problems = [];
  if (failedSignIns >= limits.failedSignInsPerHour) {
    problems.push(`- ${failedSignIns} failed sign-ins in the last hour (alert at ${limits.failedSignInsPerHour}). Someone may be guessing passwords.`);
  }
  const total5xx = edge5xx.reduce((sum, row) => sum + row.n, 0);
  if (total5xx >= limits.edge5xxPerHour) {
    const by = edge5xx.map((row) => `${row.fn} ${row.n}`).join(', ');
    problems.push(`- ${total5xx} server errors from edge functions in the last hour (${by}).`);
  }
  if (agentCalls >= limits.groqRequestsPerDay) {
    problems.push(`- ${agentCalls} voice agent calls in the last 24 hours; Groq's free tier stops at 1,000 a day.`);
  }
  const server = Number(stripeWebhook?.server || 0);
  const refused = Number(stripeWebhook?.refused || 0);
  if (server >= limits.stripeWebhook5xxPerHour) {
    problems.push(`- Billing: the Stripe webhook failed ${server} time(s) in the last hour. Stripe will resend, but check the stripe-webhook function logs before a payment is lost.`);
  }
  if (refused >= limits.stripeWebhook4xxPerHour) {
    problems.push(`- Billing: the Stripe webhook refused ${refused} requests in the last hour. If these are Stripe's, the signing secret (STRIPE_WEBHOOK_SECRET) or endpoint no longer matches.`);
  }
  const stale = Number(billingDrift?.stale_paid || 0);
  const halfCanceled = Number(billingDrift?.canceled_paid || 0);
  if (stale > 0) {
    problems.push(`- Billing: ${stale} paid plan(s) still active more than 2 days after their billing period ended. Stripe's renewal or cancellation never reached the database; compare them with Stripe.`);
  }
  if (halfCanceled > 0) {
    problems.push(`- Billing: ${halfCanceled} account(s) are canceled but still on a paid tier.`);
  }
  for (const group of crashGroups) {
    const isNew = !group.seen_before && group.times >= limits.newCrashPerHour;
    if (!isNew && group.times < limits.anyCrashPerHour) continue;
    const what = String(group.message || '').replace(/[\r\n|`]+/g, ' ').slice(0, 160);
    problems.push(`- ${isNew ? 'New crash' : 'Crash spike'}: ${group.times} times in the last hour (${group.app ? `${group.app}; ` : ''}${group.kind}; ${group.platforms || '?'}; build ${group.build || '?'}): ${what}`);
  }
  return problems;
}

async function queryLogs(sql, hours) {
  const end = new Date();
  const start = new Date(end.getTime() - hours * 3600_000);
  const url = new URL(`https://api.supabase.com/v1/projects/${process.env.SUPABASE_PROJECT_ID}/analytics/endpoints/logs`);
  url.searchParams.set('sql', sql);
  url.searchParams.set('iso_timestamp_start', start.toISOString());
  url.searchParams.set('iso_timestamp_end', end.toISOString());
  const response = await fetch(url, { headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}` } });
  if (!response.ok) throw new Error(`logs query answered ${response.status}`);
  const body = await response.json();
  if (body.error) throw new Error(`logs query failed: ${JSON.stringify(body.error).slice(0, 200)}`);
  return body.result || [];
}

/** 'free', 'pro' and so on, or null when Supabase won't say. */
async function readPlan() {
  const get = async (route) => {
    const response = await fetch(`https://api.supabase.com/v1/${route}`, { headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}` } });
    if (!response.ok) throw new Error(`${route.split('/')[0]} answered ${response.status}`);
    return response.json();
  };
  try {
    const project = await get(`projects/${process.env.SUPABASE_PROJECT_ID}`);
    return (await get(`organizations/${project.organization_slug || project.organization_id}`)).plan ?? null;
  } catch (error) {
    console.log(`plan unknown (${error.message}); using the Free plan's limits`);
    return null;
  }
}

async function queryDatabase(sql) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${process.env.SUPABASE_PROJECT_ID}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  if (!response.ok) throw new Error(`database query answered ${response.status}`);
  return response.json();
}

async function readQuotaUsage() {
  const [[database], [traffic], functionCalls, groqDaily, [r2]] = await Promise.all([
    queryDatabase(QUOTA_SQL),
    queryLogs(QUERIES.trafficOut, 24),
    queryLogs(QUERIES.functionCalls, 24),
    // The table arrives with migration 20261022070000; until then, no Groq rows.
    queryDatabase(GROQ_DAILY_SQL).catch(() => []),
    // Until migration 20261028090000 is live, no R2 rows.
    queryDatabase(R2_USAGE_SQL).catch(() => []),
  ]);
  return quotaUsageFrom({ database, traffic, functionCalls24h: Number(functionCalls[0]?.n || 0), groqDaily, r2 });
}

async function main() {
  const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null;
  const [signIns, edge5xx, agent, crashes, usage, plan, stripeWebhook, billingDrift] = await Promise.all([
    queryLogs(QUERIES.failedSignIns, 1),
    queryLogs(QUERIES.edge5xx, 1),
    queryLogs(QUERIES.agentCalls, 24),
    queryDatabase(CRASH_SPIKE_SQL),
    readQuotaUsage(),
    readPlan(),
    queryLogs(QUERIES.stripeWebhookErrors, 1),
    queryDatabase(BILLING_DRIFT_SQL),
  ]);
  const counts = {
    failedSignIns: Number(signIns[0]?.n || 0),
    edge5xx: edge5xx.map((row) => ({ fn: String(row.fn), n: Number(row.n) })),
    agentCalls: Number(agent[0]?.n || 0),
    crashGroups: (Array.isArray(crashes) ? crashes : []).map((row) => ({ ...row, times: Number(row.times) })),
    stripeWebhook: stripeWebhook[0] || null,
    billingDrift: Array.isArray(billingDrift) ? billingDrift[0] || null : null,
  };
  console.log(`failed sign-ins/hour ${counts.failedSignIns}, edge 5xx/hour ${counts.edge5xx.reduce((s, r) => s + r.n, 0)}, voice agent calls/24h ${counts.agentCalls}, crash groups over threshold ${counts.crashGroups.length}, stripe webhook 5xx/4xx ${Number(counts.stripeWebhook?.server || 0)}/${Number(counts.stripeWebhook?.refused || 0)}, paid plans out of step ${Number(counts.billingDrift?.stale_paid || 0) + Number(counts.billingDrift?.canceled_paid || 0)}`);
  const quotas = quotasFor(plan);
  console.log(`plan ${plan ?? 'unknown'}; quotas: ${Object.entries(usage).map(([key, value]) => `${key} ${Math.round((value / quotas[key].limit) * 100)}%`).join(', ')}`);
  const problems = [...problemsFrom(counts), ...quotaProblemsFrom(usage, quotas)];
  if (out) fs.writeFileSync(out, problems.length ? `${problems.join('\n')}\n` : '');
  if (problems.length) console.log(problems.join('\n'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`[backend-alerts] ${error.message}`); process.exitCode = 1; });
}
