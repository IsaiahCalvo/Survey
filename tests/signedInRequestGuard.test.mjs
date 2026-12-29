import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { withSignedInGuard } from '../src/utils/signedInRequestGuard.js';
import { isNetworkFailure } from '../src/services/offlineDocuments.js';

const URL_BASE = 'https://db.example.test';
const KEY = 'public-key';
const session = (expiresAt) => JSON.stringify({
  access_token: 'member-token', refresh_token: 'renew', token_type: 'bearer', expires_in: 3600,
  expires_at: expiresAt, user: { id: 'u1', aud: 'authenticated' },
});
const seconds = (offset) => Math.floor(Date.now() / 1000) + offset;

function makeClient({ saved, auth }) {
  const store = new Map(saved ? [['k', saved]] : []);
  const sent = [];
  const fetchImpl = async (input, init) => {
    const url = String(input);
    if (url.includes('/auth/v1/')) return auth();
    sent.push(new Headers(init.headers).get('authorization'));
    return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const client = createClient(URL_BASE, KEY, {
    auth: {
      storageKey: 'k', autoRefreshToken: false, persistSession: true, detectSessionInUrl: false,
      storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
    },
    global: { fetch: withSignedInGuard(fetchImpl, { publicKey: KEY, readItem: () => store.get('k') ?? null }) },
  });
  return { client, sent, store };
}

test('a signed-in read with a sign-in that ran out fails as "no connection", never as an empty list', async () => {
  const { client, sent, store } = makeClient({ saved: null, auth: () => { throw new Error('not asked'); } });
  await client.auth.initialize();
  // What the client answers once its own renewal tries (up to 30 s) are used up.
  store.set('k', session(seconds(-3600)));
  client.auth.getSession = async () => ({ data: { session: null }, error: new Error('offline') });
  const { data, error } = await client.from('projects').select('id').retry(false);
  assert.equal(data, null);
  assert.ok(isNetworkFailure(error, { navigatorRef: { onLine: true } }), error?.message);
  assert.deepEqual(sent, []);
});

test('a sign-in the server refused is gone from the device, so the read goes out signed out', async () => {
  const { client, sent, store } = makeClient({
    saved: session(seconds(-3600)),
    auth: () => new Response(JSON.stringify({ error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }), {
      status: 400, headers: { 'content-type': 'application/json' },
    }),
  });
  const { error } = await client.from('projects').select('id');
  assert.equal(error, null);
  assert.equal(store.has('k'), false);
  assert.deepEqual(sent, [`Bearer ${KEY}`]);
});

test('signed-out and signed-in reads pass untouched', async () => {
  const out = makeClient({ saved: null, auth: () => { throw new Error('not asked'); } });
  assert.equal((await out.client.from('projects').select('id')).error, null);
  assert.deepEqual(out.sent, [`Bearer ${KEY}`]);
  const signedIn = makeClient({ saved: session(seconds(3600)), auth: () => { throw new Error('not asked'); } });
  assert.equal((await signedIn.client.from('projects').select('id')).error, null);
  assert.deepEqual(signedIn.sent, ['Bearer member-token']);
});

test('a sign-in renewed while the request waited is used', async () => {
  const sent = [];
  const guarded = withSignedInGuard(async (_input, init) => { sent.push(new Headers(init.headers).get('authorization')); }, {
    publicKey: KEY, readItem: () => session(seconds(3600)),
  });
  await guarded(`${URL_BASE}/rest/v1/projects`, { headers: { Authorization: `Bearer ${KEY}` } });
  await guarded(`${URL_BASE}/auth/v1/token`, { headers: { Authorization: `Bearer ${KEY}` } });
  assert.deepEqual(sent, ['Bearer member-token', `Bearer ${KEY}`]);
});

const refusal = (body, status) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const DATABASE_NO = { code: '42501', message: 'permission denied for function append_annotation_updates' };
const STORAGE_NO = { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' };
const asStranger = { headers: { Authorization: `Bearer ${KEY}` } };

test('KAL-1052: once the sign-in has ended, "not allowed" to a stranger is no answer, so the work waits', async () => {
  for (const [body, status, path] of [[DATABASE_NO, 401, 'rest/v1/rpc/x'], [STORAGE_NO, 400, 'storage/v1/object/a']]) {
    let saved = session(seconds(3600));
    const guarded = withSignedInGuard(refusal(body, status), { publicKey: KEY, readItem: () => saved });
    saved = null; // the server refused to renew it
    await assert.rejects(guarded(`${URL_BASE}/${path}`, asStranger), (error) => isNetworkFailure(error, { navigatorRef: { onLine: true } }));
  }
});

test('KAL-1052: a real "not allowed" still gets through: to someone signed in, and to someone who never was', async () => {
  const member = withSignedInGuard(refusal(DATABASE_NO, 403), { publicKey: KEY, readItem: () => session(seconds(3600)) });
  assert.equal((await member(`${URL_BASE}/rest/v1/rpc/x`, { headers: { Authorization: 'Bearer member-token' } })).status, 403);
  const stranger = withSignedInGuard(refusal(DATABASE_NO, 401), { publicKey: KEY, readItem: () => null });
  assert.equal((await (await stranger(`${URL_BASE}/rest/v1/rpc/x`, asStranger)).json()).code, '42501');
});

test('KAL-1052: other failures after the sign-in ended keep their own words', async () => {
  let saved = session(seconds(3600));
  const guarded = withSignedInGuard(refusal({ code: '22P02', message: 'bad input' }, 400), { publicKey: KEY, readItem: () => saved });
  saved = null;
  assert.equal((await (await guarded(`${URL_BASE}/rest/v1/x`, asStranger)).json()).code, '22P02');
});
