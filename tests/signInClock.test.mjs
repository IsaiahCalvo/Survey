import assert from 'node:assert/strict';
import test from 'node:test';
import { withDeviceClock, withRenewedSignIn } from '../src/utils/signInClock.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const TOKEN = 'https://x.supabase.co/auth/v1/token?grant_type=refresh_token';
const ROWS = 'https://x.supabase.co/rest/v1/documents';
const FINISHED = { code: 'PGRST303', message: 'JWT expired' };
const as = (key) => ({ headers: { authorization: `Bearer ${key}` } });

test('the end of a sign-in key is kept by the device’s own clock', async () => {
  const server = 1_000_000;
  const answer = { access_token: 'a', refresh_token: 'r', expires_in: 3600, expires_at: server + 3600 };
  for (const off of [-10_800, 10_800, 5]) {
    const get = withDeviceClock(async () => json(answer), { now: () => (server + off) * 1000 });
    const { expires_at: ends } = await (await get(TOKEN, {})).json();
    assert.equal(ends, server + 3600 + (Math.abs(off) > 30 ? off : 0));
  }
});

test('other answers pass as they came', async () => {
  const refused = json({ error: 'no' }, 400);
  assert.equal(await withDeviceClock(async () => refused)(TOKEN, {}), refused);
  const rows = json([{ id: 1 }]);
  assert.equal(await withDeviceClock(async () => rows)(ROWS, {}), rows);
});

test('a key the server calls finished is renewed once, and every request goes out again', async () => {
  let renewals = 0;
  const sent = [];
  const send = withRenewedSignIn(async (url, init) => {
    const key = new Headers(init.headers).get('authorization');
    sent.push([key, init.body]);
    return key === 'Bearer new' ? json([1]) : json(FINISHED, 401);
  }, { publicKey: 'public', renew: async () => { renewals += 1; return 'new'; } });
  const answers = await Promise.all([1, 2, 3].map((n) => send(ROWS, { ...as('old'), method: 'POST', body: `row ${n}` })));
  assert.deepEqual(answers.map((r) => r.status), [200, 200, 200]);
  assert.equal(renewals, 1);
  assert.deepEqual(sent.filter(([key]) => key === 'Bearer new').map(([, body]) => body).sort(), ['row 1', 'row 2', 'row 3']);
});

test('Storage says it in its own words', async () => {
  const send = withRenewedSignIn(async (url, init) => (new Headers(init.headers).get('authorization') === 'Bearer new'
    ? json({ Key: 'k' }) : json({ statusCode: '403', error: 'Unauthorized', message: '"exp" claim timestamp check failed' }, 400)), { publicKey: 'public', renew: async () => 'new' });
  assert.equal((await send('https://x.supabase.co/storage/v1/object/documents/a', as('old'))).status, 200);
});

test('a real refusal, a stranger’s request and a renewal that fails are answered once', async () => {
  let renewals = 0;
  let now = 0;
  const options = { publicKey: 'public', renew: async () => { renewals += 1; return null; }, clock: () => now };
  const refused = withRenewedSignIn(async () => json({ code: '42501', message: 'not allowed' }, 401), options);
  assert.equal((await refused(ROWS, as('old'))).status, 401);
  const finished = withRenewedSignIn(async () => json(FINISHED, 401), options);
  assert.equal((await finished(ROWS, as('public'))).status, 401);
  assert.equal(renewals, 0);
  const answer = await finished(ROWS, as('old'));
  assert.deepEqual(await answer.json(), FINISHED);
  await finished(ROWS, as('old'));
  assert.equal(renewals, 1, 'it does not ask again at once');
  now = 60_000;
  await finished(ROWS, as('old'));
  assert.equal(renewals, 2);
});
