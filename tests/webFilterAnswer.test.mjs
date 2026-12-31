// A web filter that answers in the server's place never signs anyone out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { canReachServer } from '../src/utils/serverReachable.js';
import { failureReason } from '../src/utils/failureWords.js';
import { pdfServerTrouble, FILE_BLOCKED } from '../src/utils/pdfServerTrouble.js';
import { FILTER_ANSWERED, withoutFilterAnswers } from '../src/utils/webFilterAnswer.js';

const KEY = 'sb-test-auth-token';
const jwt = (exp) => ['{"alg":"HS256"}', JSON.stringify({ exp, sub: 'u' }), 'x'].map((part) => Buffer.from(part).toString('base64url')).join('.');
const answer = (status, type, body) => async () => new Response(body, { status, headers: { 'content-type': type } });
const signedInWithOldKey = (fetchImpl) => {
  const kept = new Map([[KEY, JSON.stringify({
    access_token: jwt(1_000), refresh_token: 'r', expires_at: 1_000, expires_in: 3600, token_type: 'bearer', user: { id: 'u' },
  })]]);
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  const client = createClient('https://test.supabase.co', 'anon', {
    auth: { storage, storageKey: KEY, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: withoutFilterAnswers(fetchImpl) },
  });
  return { client, kept };
};

test('a filter’s 403 page while the key renews keeps the sign-in; the server’s own refusal ends it', async (t) => {
  t.mock.method(console, 'error', () => {});
  const filtered = signedInWithOldKey(answer(403, 'text/html; charset=utf-8', '<html>Blocked</html>'));
  await filtered.client.auth.refreshSession();
  assert.equal(filtered.kept.has(KEY), true);
  const refused = signedInWithOldKey(answer(400, 'application/json', '{"code":"refresh_token_not_found","message":"Invalid Refresh Token"}'));
  await refused.client.auth.refreshSession();
  assert.equal(refused.kept.has(KEY), false);
});

test('only a 4xx web page counts; everything else passes through', async () => {
  for (const [status, type] of [[200, 'text/html'], [403, 'application/json'], [429, 'text/html'], [503, 'text/html']]) {
    assert.equal((await withoutFilterAnswers(answer(status, type, 'x'))('https://x')).status, status);
  }
  assert.equal((await withoutFilterAnswers(answer(200, 'text/html', 'x'))('https://x/storage/v1/object/a.html')).status, 200);
  await assert.rejects(withoutFilterAnswers(answer(200, 'text/html', 'x'))('https://x/rest/v1/documents'), { message: FILTER_ANSWERED });
  assert.equal(await canReachServer('https://x', { fetchImpl: answer(403, 'text/html', 'x'), online: true }), false);
  assert.equal(await canReachServer('https://x', { fetchImpl: answer(401, 'application/json', '{}'), online: true }), true);
  await assert.rejects(withoutFilterAnswers(answer(407, 'text/html', 'x'))('https://x'), { name: 'TypeError', message: FILTER_ANSWERED });
});

test('it is said in words, and the app’s one client goes through it', () => {
  assert.match(failureReason(new TypeError(FILTER_ANSWERED), { isOnline: true }), /network may be blocking this/);
  assert.equal(pdfServerTrouble(FILTER_ANSWERED), FILE_BLOCKED);
  assert.match(readFileSync(new URL('../src/supabaseClient.js', import.meta.url), 'utf8'), /serverWatch\.wrap\(withoutFilterAnswers\(/);
});
