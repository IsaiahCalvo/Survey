// KAL-1038: a sign-in that ran out with no internet must not hold the app for 30 s.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { isAuthRetryableFetchError } from '@supabase/auth-js';
import { createServerWatch, onServerBack } from '../src/utils/serverReachable.js';
import { withQuickOfflineAuth } from '../src/utils/quickOfflineAuth.js';

const KEY = 'sb-test';
const sec = () => Math.floor(Date.now() / 1000);
const session = (expiresIn, token = 'old') => ({
  access_token: token, refresh_token: `r-${token}`, token_type: 'bearer', expires_in: 3600, expires_at: sec() + expiresIn, user: { id: 'me' },
});

function setup(expiresIn, { up = false } = {}) {
  const net = { up, calls: [] };
  const store = new Map(expiresIn === null ? [] : [[KEY, JSON.stringify(session(expiresIn))]]);
  const watch = createServerWatch({ check: async () => net.up, retryMs: [50] });
  const fetchImpl = async (input) => {
    const url = String(input?.url ?? input);
    net.calls.push(url);
    if (!net.up) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(url.includes('/token') ? session(3600, 'new') : []), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const client = createClient('http://localhost:1', 'public', {
    auth: { storageKey: KEY, autoRefreshToken: false, detectSessionInUrl: false, storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } },
    global: { fetch: watch.wrap(fetchImpl) },
  });
  withQuickOfflineAuth(client, { watch, readSaved: () => JSON.parse(store.get(KEY) || 'null'), online: () => true });
  return { net, store, client };
}
// Left to Supabase, a renewal asks 8 times or more before it gives up.
const renewals = (net) => net.calls.filter((url) => url.includes('/token')).length;

test('with the server gone, a sign-in that ran out answers at once and stays saved', async () => {
  const { client, store, net } = setup(-60);
  const value = await client.auth.getSession();
  assert.ok(renewals(net) <= 2, 'answered while the renewal still runs');
  assert.equal(value.data.session, null);
  assert.ok(isAuthRetryableFetchError(value.error), 'callers read it as "wait", not "signed out"');
  assert.ok(store.get(KEY));
  const before = net.calls.length;
  await client.auth.getSession();
  assert.equal(net.calls.length, before);
});

test('one that is about to run out is still used', async () => {
  const { client, net } = setup(40);
  const value = await client.auth.getSession();
  assert.ok(renewals(net) <= 2);
  assert.equal(value.data.session.access_token, 'old');
  assert.equal(value.error, null);
});

test('when the server is back the sign-in is renewed', async () => {
  const { client, net } = setup(-60);
  await client.auth.getSession();
  net.up = true;
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  assert.equal((await client.auth.getSession()).data.session.access_token, 'new');
});

test('a renewal that gave up is tried again as soon as the server is back, not a minute later', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const wait = async (ms) => {
    for (let gone = 0; gone < ms; gone += 100) { t.mock.timers.tick(100); await new Promise((resolve) => { setImmediate(resolve); }); }
  };
  const { client, net } = setup(-60);
  client.auth.getSession();
  await wait(35_000); // Supabase stops trying after 30 s
  const tries = renewals(net);
  await wait(5_000);
  assert.equal(renewals(net), tries, 'it gave up');
  net.up = true;
  await wait(200);
  let value;
  client.auth.getSession().then((answer) => { value = answer; });
  await wait(1_000);
  assert.equal(value.data.session?.access_token, 'new');
});

test('a good sign-in and no sign-in are left to Supabase', async () => {
  assert.equal((await setup(3000).client.auth.getSession()).data.session.access_token, 'old');
  assert.deepEqual((await setup(null).client.auth.getSession()).data, { session: null });
  assert.equal((await setup(-60, { up: true }).client.auth.getSession()).data.session.access_token, 'new');
});

test('a read is not tried again while the server is known to be gone', async () => {
  const { client, net } = setup(3000);
  await client.auth.getSession();
  await fetchFails(client);
  net.calls.length = 0;
  const value = await client.from('documents').select('id');
  assert.ok(value.error);
  assert.equal(net.calls.length, 1);
  net.up = true;
  assert.deepEqual((await client.from('documents').select('id')).data, []);
});

// Any failed request makes the watch look.
async function fetchFails(client) {
  await client.from('documents').select('id').retry(false);
  await new Promise((resolve) => { setTimeout(resolve, 20); });
}

test('onServerBack runs once the server answers again, not when it goes', async () => {
  let up = false;
  let back = 0;
  const watch = createServerWatch({ check: async () => up, retryMs: [10] });
  const stop = onServerBack(() => { back += 1; }, watch);
  await watch.ask();
  assert.equal(back, 0);
  up = true;
  await watch.ask();
  assert.equal(back, 1);
  stop();
  up = false;
  await watch.ask();
  up = true;
  await watch.ask();
  assert.equal(back, 1);
});
