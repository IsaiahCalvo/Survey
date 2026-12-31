import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withRateLimitRetry } from '../src/utils/rateLimitRetry.js';

const REST = 'https://x.supabase.co/rest/v1/project_items?id=eq.1';
const FN = 'https://x.supabase.co/functions/v1/survey-agent';
const busy = (headers) => new Response('{"message":"Too Many Requests"}', { status: 429, headers });
const ok = () => new Response('[]', { status: 200 });

function setup(answers) {
  const sent = [];
  const waits = [];
  const fetchImpl = async (url, init) => { sent.push(init?.body); return answers[Math.min(sent.length, answers.length) - 1](); };
  return { sent, waits, run: withRateLimitRetry(fetchImpl, { wait: async (ms) => { waits.push(ms); } }) };
}

test('a busy database is asked again with the same body, then the save goes through (#2544)', async () => {
  const { sent, waits, run } = setup([busy, busy, ok]);
  assert.equal((await run(REST, { method: 'PATCH', body: 'a' })).status, 200);
  assert.deepEqual(sent, ['a', 'a', 'a']);
  assert.deepEqual(waits, [2000, 4000]);
});

test('Retry-After sets the wait; a long one is not waited for', async () => {
  const short = setup([() => busy({ 'retry-after': '3' }), ok]);
  assert.equal((await short.run(FN, {})).status, 200);
  assert.deepEqual(short.waits, [3000]);
  const long = setup([() => busy({ 'retry-after': '3600' }), ok]);
  assert.equal((await long.run(REST, {})).status, 429);
  assert.deepEqual(long.waits, []);
});

test('it gives up after two tries, and never retries other errors or a function’s own limit', async () => {
  const always = setup([busy]);
  assert.equal((await always.run(REST, {})).status, 429);
  assert.equal(always.sent.length, 3);
  for (const [url, answer] of [[FN, busy], ['https://x.supabase.co/auth/v1/token', busy], [REST, () => new Response('', { status: 500 })]]) {
    const { sent, run } = setup([answer]);
    await run(url, {});
    assert.equal(sent.length, 1, url);
  }
});

test('a cancelled request is not sent again', async () => {
  const stop = new AbortController();
  let sent = 0;
  const run = withRateLimitRetry(async () => { sent += 1; return busy(); }, { wait: async () => stop.abort() });
  assert.equal((await run(REST, { signal: stop.signal })).status, 429);
  assert.equal(sent, 1);
});

test('the Supabase client uses it', () => {
  assert.match(readFileSync(new URL('../src/supabaseClient.js', import.meta.url), 'utf8'), /fetch: withSignedInGuard\(withRenewedSignIn\(withDeviceClock\(withRateLimitRetry\(serverWatch\.wrap\(withoutFilterAnswers\(withLeavingKeepalive\(checkpointBodyFetch\)\)\)\)\), \{/);
});
