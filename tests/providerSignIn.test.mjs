// KAL-1059: Microsoft brings a person straight back to accounts.kalvoe.com.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  comesBackToAccounts, finishProviderSignIn, isProviderReturn, providerSignInAddress,
} from '../src/accounts/providerSignIn.js';

import { readAccountsRequest } from '../src/accounts/accountsRequest.js';

const ORIGIN = 'https://accounts.kalvoe.com';
const BACK = `${ORIGIN}/sign-in?return_to=${encodeURIComponent('https://plot.kalvoe.com/?job=7')}`;

function memory() {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: (key) => items.delete(key),
  };
}

async function started() {
  const storage = memory();
  const asked = new URL(await providerSignInAddress('azure', BACK, { origin: ORIGIN, storage }));
  return { storage, asked, state: asked.searchParams.get('state') };
}

function comeBack(storage, hash, { token = { id_token: 'signed' }, ok = true, session = {}, error = null } = {}) {
  const sent = {};
  return finishProviderSignIn({
    location: new URL(`${ORIGIN}/auth/callback#${hash}`),
    storage,
    fetchImpl: async (url, options) => {
      Object.assign(sent, { url, form: options.body });
      return { ok, json: async () => token };
    },
    auth: { signInWithIdToken: async (given) => { sent.given = given; return { data: { session }, error }; } },
  }).then((next) => ({ next, sent }));
}

// "Link" in an app's Settings: the answer is added to the account in hand.
const APP = 'https://plot.kalvoe.com/?job=7';
async function linkBack({ hash, who = 'me', answer = { data: { session: {} }, error: null } }) {
  const storage = memory();
  const asked = new URL(await providerSignInAddress('google', APP, { origin: ORIGIN, storage, link: 'me' }));
  const sent = {};
  const next = await finishProviderSignIn({
    location: new URL(`${ORIGIN}/auth/callback#${hash}&state=${asked.searchParams.get('state')}`),
    storage,
    fetchImpl: async () => assert.fail('Google sends the answer itself'),
    auth: {
      getSession: async () => ({ data: { session: who ? { user: { id: who } } : null } }),
      linkIdentity: async (given) => { sent.given = given; return answer; },
      signInWithIdToken: async () => assert.fail('it would sign in as somebody else'),
    },
  });
  return { next, sent, asked };
}

test('linking adds the signed answer to the account and goes back to the app', async () => {
  const { next, sent, asked } = await linkBack({ hash: 'id_token=fromGoogle' });
  assert.deepEqual(next, { goTo: APP });
  assert.equal(sent.given.token, 'fromGoogle');
  assert.equal(sha(sent.given.nonce, 'hex'), asked.searchParams.get('nonce'));
  assert.doesNotMatch(asked.toString(), /supabase/);
});

test('linking never lands on another account, and says why when it can not', async () => {
  for (const who of ['', 'somebody else']) {
    const { next, sent } = await linkBack({ hash: 'id_token=t', who });
    const back = new URL(next.goTo);
    assert.equal(back.pathname, '/sign-in');
    assert.equal(back.searchParams.get('return_to'), APP);
    assert.deepEqual(sent, {});
  }
  assert.deepEqual((await linkBack({ hash: 'error=access_denied' })).next, { goTo: APP });
  const taken = await linkBack({ hash: 'id_token=t', answer: { data: {}, error: { code: 'identity_already_exists' } } });
  assert.deepEqual(readAccountsRequest(new URL(taken.next.goTo)).link, { provider: 'google', problem: 'taken' });
  for (const lost of [{ hash: 'error=server_error' }, { hash: 'id_token=t', answer: { data: {}, error: { code: 'bad' } } }]) {
    assert.deepEqual((await linkBack(lost)).next, { retry: 'google', back: APP, link: true });
  }
});

const sha = (text, as) => createHash('sha256').update(text).digest(as);

test('Microsoft is asked to come back to accounts.kalvoe.com and nothing names the sign-in server', async () => {
  const { asked } = await started();
  assert.equal(asked.origin + asked.pathname, 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
  assert.equal(asked.searchParams.get('redirect_uri'), `${ORIGIN}/auth/callback`);
  assert.equal(asked.searchParams.get('prompt'), 'select_account');
  assert.equal(asked.searchParams.get('code_challenge_method'), 'S256');
  assert.doesNotMatch(asked.toString(), /supabase|plot\.kalvoe/);
  assert.equal(isProviderReturn(new URL(`${ORIGIN}/auth/callback/`)), true);
  assert.equal(isProviderReturn(new URL(`${ORIGIN}/sign-in`)), false);
});

test('Google comes back the same way, with the signed answer itself', async () => {
  const storage = memory();
  const asked = new URL(await providerSignInAddress('google', BACK, { origin: ORIGIN, storage }));
  assert.equal(asked.origin + asked.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(asked.searchParams.get('redirect_uri'), `${ORIGIN}/auth/callback`);
  assert.equal(asked.searchParams.get('response_type'), 'id_token');
  assert.equal(asked.searchParams.get('code_challenge'), null);
  const { next, sent } = await comeBack(storage, `id_token=fromGoogle&state=${asked.searchParams.get('state')}`);
  assert.deepEqual(next, { goTo: BACK });
  assert.equal(sent.url, undefined);
  assert.equal(sent.given.provider, 'google');
  assert.equal(sent.given.token, 'fromGoogle');
  assert.equal(sha(sent.given.nonce, 'hex'), asked.searchParams.get('nonce'));
});

test('any other provider keeps the older way', () => {
  assert.equal(comesBackToAccounts('azure'), true);
  assert.equal(comesBackToAccounts('google'), true);
  assert.equal(comesBackToAccounts('constructor'), false);
});

test('the answer is traded for a session and the person lands where they started', async () => {
  const { storage, asked, state } = await started();
  const { next, sent } = await comeBack(storage, `code=abc&state=${state}`);
  assert.deepEqual(next, { goTo: BACK });
  assert.equal(sent.form.get('code'), 'abc');
  assert.equal(sent.form.get('redirect_uri'), `${ORIGIN}/auth/callback`);
  assert.equal(sha(sent.form.get('code_verifier'), 'base64url'), asked.searchParams.get('code_challenge'));
  assert.equal(sent.given.provider, 'azure');
  assert.equal(sent.given.token, 'signed');
  assert.equal(sha(sent.given.nonce, 'hex'), asked.searchParams.get('nonce'));
});

test('an answer this tab did not ask for is never used', async () => {
  const { storage } = await started();
  for (const [kept, hash] of [[storage, 'code=abc&state=other'], [memory(), 'code=abc&state=x'], [memory(), 'code=abc']]) {
    const { next, sent } = await comeBack(kept, hash);
    assert.deepEqual(next, { goTo: `${ORIGIN}/sign-in?error=server_error` });
    assert.deepEqual(sent, {});
  }
});

test('an answer works once', async () => {
  const { storage, state } = await started();
  await comeBack(storage, `code=abc&state=${state}`);
  assert.match((await comeBack(storage, `code=abc&state=${state}`)).next.goTo, /error=server_error/);
});

test('closing the Microsoft page goes back to the form, with the app to return to kept', async () => {
  const { storage, state } = await started();
  const { next } = await comeBack(storage, `error=access_denied&state=${state}`);
  const back = new URL(next.goTo);
  assert.equal(back.searchParams.get('error'), 'access_denied');
  assert.equal(back.searchParams.get('return_to'), 'https://plot.kalvoe.com/?job=7');
});

test('any other trouble signs in the older way', async () => {
  const cases = [
    ['error=temporarily_unavailable', {}], ['code=abc', { ok: false }], ['code=abc', { token: {} }],
    ['code=abc', { session: null, error: { code: 'bad' } }],
  ];
  for (const [hash, answers] of cases) {
    const { storage, state } = await started();
    const { next } = await comeBack(storage, `${hash}&state=${state}`, answers);
    assert.deepEqual(next, { retry: 'azure', back: BACK }, hash);
  }
});
