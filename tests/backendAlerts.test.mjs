import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRASH_SPIKE_SQL, FREE_PLAN_QUOTAS, QUERIES, QUOTAS, THRESHOLDS, problemsFrom, quotaProblemsFrom, quotasFor, quotaUsageFrom,
} from '../scripts/backend-alerts.mjs';

const quiet = { failedSignIns: 2, edge5xx: [], agentCalls: 10 };

test('a quiet hour raises nothing', () => {
  assert.deepEqual(problemsFrom(quiet), []);
});

test('each spike raises its own line at its threshold', () => {
  assert.equal(problemsFrom({ ...quiet, failedSignIns: THRESHOLDS.failedSignInsPerHour }).length, 1);
  const errors = problemsFrom({ ...quiet, edge5xx: [{ fn: 'survey-agent', n: 3 }, { fn: 'send-email', n: 2 }] });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /5 server errors.*survey-agent 3, send-email 2/);
  assert.match(problemsFrom({ ...quiet, agentCalls: 800 })[0], /Groq/);
  assert.equal(problemsFrom({ failedSignIns: 99, edge5xx: [{ fn: 'x', n: 9 }], agentCalls: 999 }).length, 3);
});

test('queries use ClickHouse log fields and never select whole rows', () => {
  for (const sql of Object.values(QUERIES)) {
    assert.match(sql, /from logs where source = '/);
    assert.doesNotMatch(sql, /event_message|select \*|count\(\*\)/);
  }
});

test('crash groups: a new crash 10+ times or any crash 100+ times raises an alert', () => {
  const base = { failedSignIns: 0, edge5xx: [], agentCalls: 0 };
  const problems = problemsFrom({ ...base, crashGroups: [
    { kind: 'error', message: 'x is undefined', times: 12, seen_before: false, platforms: 'web-phone', build: '2.0.1' },
    { kind: 'error', message: 'old one', times: 50, seen_before: true },
    { kind: 'request', message: 'GET /rest/v1/documents -> 503', times: 140, seen_before: true, platforms: 'ios-app' },
    { kind: 'error', message: 'rare', times: 3, seen_before: false },
  ] });
  assert.equal(problems.length, 2);
  assert.match(problems[0], /^- New crash: 12 times .*web-phone; build 2\.0\.1\): x is undefined$/);
  assert.match(problems[1], /^- Crash spike: 140 times .*request; ios-app/);
});

test('crash query applies the thresholds before its row limit', () => {
  // Otherwise 20 busy known crashes could push a new one out of the list.
  const filter = CRASH_SPIKE_SQL.indexOf(`times >= ${THRESHOLDS.anyCrashPerHour}`);
  assert.ok(CRASH_SPIKE_SQL.includes(`having sum(repeats) >= ${THRESHOLDS.newCrashPerHour}`));
  assert.ok(filter > 0 && filter < CRASH_SPIKE_SQL.indexOf('limit 20'));
});

test('quotas: a line at 80% of each limit, with what going past costs', () => {
  const GB = 1024 ** 3;
  const usage = quotaUsageFrom({
    database: { database_bytes: 104_418_451, storage_bytes: 189_407_634, monthly_active_users: 4 },
    traffic: { file_bytes: '2000', api_calls: '10' },
    functionCalls24h: 1000,
    groqDaily: [{ kind: 'speak', requests: 85, tokens: 400, audio_seconds: 0 }, { kind: 'turn', requests: 10, tokens: 5000 }],
  });
  assert.equal(usage.egressBytesPerMonth, (2000 + 10 * 2500) * 30 + 0.8e9, 'files, data answers and the database backup');
  assert.equal(usage.functionCallsPerMonth, 30_000);
  assert.equal(usage.groqSpeakTokens, 100, 'speak counts characters; 4 per token');
  const problems = quotaProblemsFrom(usage);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^- Voice agent spoken replies today \(orpheus\): 85 of 100 \(85%\)\. Past it: .*\$22/);

  const full = quotaProblemsFrom({ databaseBytes: 7 * GB, storageBytes: 79 * GB, egressBytesPerMonth: 0, monthlyActiveUsers: 80_000 });
  assert.equal(full.length, 2);
  assert.match(full[0], /Database size: 7\.00 GB of 8\.00 GB \(88%\)/);
  assert.match(full[1], /Monthly active users: 80,000 of 100,000/);
  for (const quota of Object.values(QUOTAS)) assert.ok(quota.limit > 0 && quota.over, quota.label);
});

test("the limits follow the plan: Free's are far tighter, and an unknown plan gets them", () => {
  assert.equal(quotasFor('pro'), QUOTAS);
  assert.equal(quotasFor('free'), FREE_PLAN_QUOTAS);
  assert.equal(quotasFor(null), FREE_PLAN_QUOTAS);
  assert.deepEqual(Object.keys(FREE_PLAN_QUOTAS), Object.keys(QUOTAS));
  const database = { database_bytes: 122e6, storage_bytes: 572e6, monthly_active_users: 40 };
  // 2026-12-23 without its one-time file backup: quiet on both plans.
  const quietDay = quotaUsageFrom({ database, traffic: { file_bytes: 3e6, api_calls: 15_000 } });
  assert.deepEqual(quotaProblemsFrom(quietDay, quotasFor('free')), []);
  // 2026-12-18: a test browser pulled 1 GB of files in a day. Nothing on Pro,
  // but on Free five such days block all three apps.
  const heavyDay = quotaUsageFrom({ database, traffic: { file_bytes: 1.03e9, api_calls: 18_000 } });
  assert.deepEqual(quotaProblemsFrom(heavyDay, quotasFor('pro')), []);
  const [line, ...rest] = quotaProblemsFrom(heavyDay, quotasFor('free'));
  assert.equal(rest.length, 0);
  assert.match(line, /^- Traffic out .* of 5\.00 GB \(\d+%\)\. Past it: Supabase can block Survey, Walkthru and Plot/);
});

test('billing (KAL-447): any webhook 5xx, a run of refusals, and paid plans out of step with Stripe', async () => {
  const { BILLING_DRIFT_SQL } = await import('../scripts/backend-alerts.mjs');
  assert.deepEqual(problemsFrom({ ...quiet, stripeWebhook: { server: 0, refused: 2 }, billingDrift: { stale_paid: 0, canceled_paid: 0 } }), []);
  const failed = problemsFrom({ ...quiet, stripeWebhook: { server: 1, refused: 0 } });
  assert.equal(failed.length, 1);
  assert.match(failed[0], /^- Billing: the Stripe webhook failed 1 time/);
  assert.match(problemsFrom({ ...quiet, stripeWebhook: { server: 0, refused: 3 } })[0], /STRIPE_WEBHOOK_SECRET/);
  const drift = problemsFrom({ ...quiet, billingDrift: { stale_paid: '2', canceled_paid: '1' } });
  assert.equal(drift.length, 2);
  assert.match(drift[0], /2 paid plan\(s\) still active more than 2 days after/);
  assert.match(drift[1], /1 account\(s\) are canceled but still on a paid tier/);
  // Counts only: the repo and its CI logs are public.
  assert.doesNotMatch(BILLING_DRIFT_SQL, /email|user_id|stripe_customer_id\b/);
  assert.match(BILLING_DRIFT_SQL, /from public\.user_subscriptions where tier <> 'free'/);
  assert.match(QUERIES.stripeWebhookErrors, /\/functions\/v1\/stripe-webhook%/);
  // A HEAD answer logs the file's length but sends no body (KAL-1032).
  assert.match(QUERIES.trafficOut, /sumIf\([\s\S]*'request\.method'\] != 'HEAD'\) as file_bytes/);
});

test('crash spikes cover Walkthru, whose crashes sit in the same database', () => {
  assert.match(CRASH_SPIKE_SQL, /from public\.client_errors/);
  assert.match(CRASH_SPIKE_SQL, /from walkthru\.client_errors/);
  const [line] = problemsFrom({ ...quiet, crashGroups: [{ app: 'Walkthru', kind: 'error', message: 'boom', times: 12, seen_before: false }] });
  assert.match(line, /^- New crash: 12 times in the last hour \(Walkthru; error;/);
});
