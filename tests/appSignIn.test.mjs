// KAL-1075: Google and Microsoft bring a person straight back to the phone app
// through accounts.kalvoe.com. The sign-in server's own address never shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { appReturn } from '../functions/_lib/appSignIn.js';
import { onRequest } from '../functions/_middleware.js';
import { answerAccountsAuth } from '../functions/_lib/accountsAuth.js';
import { isAllowedOAuthStartUrl } from '../mobile-expo/src/nativeShellProtocol.js';
import { askForSignedAnswer } from '../src/utils/appSignIn.js';
import { SIGN_IN_SERVER } from '../src/utils/signInStart.js';

const ACCOUNTS = 'https://accounts.kalvoe.com';
const WALKTHRU = 'walkthrough://auth-callback';
const INSTALLED_SURVEY = 'https://survey.kalvoe.com/auth/native-return';
const ID = '019fd954-cd01-705b-a108-2e1ac9f755d7';
const EXPO_GO = `exp://u.expo.dev/update/${ID}/--/auth-callback`;
const sha = (text) => createHash('sha256').update(text).digest('hex');

const olderStart = (provider, back) => `${ACCOUNTS}/auth/v1/authorize?${new URLSearchParams({
  provider, redirect_to: back, code_challenge: 'abc', code_challenge_method: 's256', prompt: 'select_account',
})}`;

async function start(provider, back) {
  const asked = await askForSignedAnswer(olderStart(provider, back));
  const response = await answerAccountsAuth(new Request(asked.url), {
    fetchImpl: async () => assert.fail('the sign-in server is not on the way'),
  });
  const cookie = response.headers.get('set-cookie');
  return { asked, response, cookie, to: new URL(response.headers.get('location')) };
}

function comeBack(cookie, answer, fetchImpl = async () => assert.fail('nothing to ask')) {
  return answerAccountsAuth(new Request(`${ACCOUNTS}/auth/callback`, {
    method: 'POST',
    headers: { cookie: `other=1; ${(cookie || 'x=1').split(';')[0]}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(answer).toString(),
  }), { fetchImpl });
}

test('Google: from the app to Google and back to the app, with only Kal Voe\'s address between', async () => {
  const { asked, response, cookie, to } = await start('google', EXPO_GO);
  assert.ok(isAllowedOAuthStartUrl(asked.url, EXPO_GO), 'the phone app already published opens it');
  assert.equal(response.status, 303);
  assert.equal(to.origin, 'https://accounts.google.com');
  assert.equal(to.searchParams.get('redirect_uri'), `${ACCOUNTS}/auth/callback`);
  assert.equal(to.searchParams.get('response_mode'), 'form_post');
  assert.equal(to.searchParams.get('prompt'), 'select_account');
  assert.equal(to.searchParams.get('nonce'), sha(asked.nonce));
  assert.doesNotMatch(to.toString() + decodeURIComponent(cookie), new RegExp(`supabase|${asked.nonce}`), 'the number stays in the app');
  assert.match(cookie, /^__Host-kv_app_sign_in=.+; Path=\/; Secure; HttpOnly; SameSite=None; Max-Age=900$/);

  const done = await comeBack(cookie, { id_token: 'signed.by.google', state: to.searchParams.get('state') });
  assert.equal(done.status, 303);
  assert.equal(done.headers.get('location'), `${EXPO_GO}?id_token=signed.by.google&state=${asked.state}`);
  assert.match(done.headers.get('set-cookie'), /^__Host-kv_app_sign_in=; .*Max-Age=0$/, 'it works once');
});

test('Microsoft: its code is traded here, and the app gets the signed answer', async () => {
  const { asked, cookie, to } = await start('azure', WALKTHRU);
  assert.equal(to.origin, 'https://login.microsoftonline.com');
  const sent = {};
  const done = await comeBack(cookie, { code: 'one', state: to.searchParams.get('state') }, async (url, options) => {
    Object.assign(sent, { url, ...options });
    return Response.json({ id_token: 'signed.by.microsoft' });
  });
  assert.equal(new URL(sent.url).origin, 'https://login.microsoftonline.com');
  assert.equal(sent.headers.Origin, ACCOUNTS, 'Microsoft refuses a web page\'s code without it');
  assert.equal(
    createHash('sha256').update(sent.body.get('code_verifier')).digest('base64url'),
    to.searchParams.get('code_challenge'),
  );
  assert.equal(done.headers.get('location'), `${WALKTHRU}?id_token=signed.by.microsoft&state=${asked.state}`);
});

test('the installed Survey app is opened straight from accounts.kalvoe.com', async () => {
  const { asked, cookie, to } = await start('google', INSTALLED_SURVEY);
  const done = await comeBack(cookie, { id_token: 't', state: to.searchParams.get('state') });
  assert.equal(done.headers.get('location'), `com.kalvoe.survey.expo://auth-callback?id_token=t&state=${asked.state}`);
});

test('only our own apps get an answer', () => {
  for (const ours of [
    WALKTHRU, INSTALLED_SURVEY, EXPO_GO,
    `exp://u.expo.dev/7522d24f-7afd-4d5b-a5c0-58f2ea863c28/branch/${ID}/--/auth-callback`,
    `exp://u.expo.dev/7522d24f-7afd-4d5b-a5c0-58f2ea863c28/group/${ID}/--/auth-callback`,
    'exp://u.expo.dev/37099fcd-5298-4641-ad9f-a5002e64c4de/--/auth-callback',
    'exp://u.expo.dev/37099fcd-5298-4641-ad9f-a5002e64c4de/--/auth-callback?channel-name=preview&runtime-version=exposdk%3A55.0.0',
  ]) assert.ok(appReturn(ours), ours);
  for (const other of [
    '', 'https://evil.example/', 'https://survey.kalvoe.com/', 'walkthrough://auth-callback.evil', 'walkthrough://other',
    'exp://evil.example/--/auth-callback', `exp://u.expo.dev/${ID}/--/auth-callback`, `${EXPO_GO}/x`, `${EXPO_GO}#x`,
    'javascript:alert(1)', `x${EXPO_GO}`, `${EXPO_GO}\n`,
  ]) assert.equal(appReturn(other), '', other);
  const settings = readFileSync(new URL('../scripts/supabase-auth-settings.mjs', import.meta.url), 'utf8');
  for (const allowed of ['walkthrough://**', 'exp://**', 'https://survey.kalvoe.com/**']) {
    assert.ok(settings.includes(`'${allowed}'`), `the sign-in server allows ${allowed} too`);
  }
});

test('a request that is not one of our apps\' goes the older way', async () => {
  const { url } = await askForSignedAnswer(olderStart('google', 'https://evil.example/'));
  const { url: apple } = await askForSignedAnswer(olderStart('apple', WALKTHRU));
  const badNumber = new URL((await askForSignedAnswer(olderStart('google', WALKTHRU))).url);
  badNumber.searchParams.set('app_nonce', 'short');
  for (const address of [url, apple, badNumber.toString(), olderStart('google', WALKTHRU)]) {
    const asked = [];
    await answerAccountsAuth(new Request(address), {
      fetchImpl: async (to) => { asked.push(to); return new Response(null, { status: 302, headers: { location: 'https://accounts.google.com/x' } }); },
    });
    assert.equal(asked.length, 1);
    assert.ok(asked[0].startsWith(`${SIGN_IN_SERVER}/auth/v1/authorize?`));
    assert.doesNotMatch(asked[0], /app_/);
  }
});

test('saying no goes back to the app; any other trouble goes on the older way', async () => {
  const { asked, cookie, to } = await start('azure', WALKTHRU);
  const state = to.searchParams.get('state');
  const no = new URL((await comeBack(cookie, { error: 'access_denied', state })).headers.get('location'));
  assert.equal(no.searchParams.get('error'), 'access_denied');
  assert.equal(no.searchParams.get('state'), asked.state);
  for (const [answer, fetchImpl] of [
    [{ error: 'server_error', state }],
    [{ code: 'one', state }, async () => new Response('{}', { status: 400 })],
    [{ code: 'one', state }, async () => { throw new Error('lost'); }],
  ]) {
    assert.equal((await comeBack(cookie, answer, fetchImpl)).headers.get('location'), olderStart('azure', WALKTHRU));
  }
});

test('a sign-in to add to an account never goes on the older way', async () => {
  const asked = await askForSignedAnswer(olderStart('google', WALKTHRU), { only: true });
  assert.ok(isAllowedOAuthStartUrl(asked.url, WALKTHRU));
  const out = await answerAccountsAuth(new Request(asked.url));
  const to = new URL(out.headers.get('location'));
  const back = (answer) => comeBack(out.headers.get('set-cookie'), { ...answer, state: to.searchParams.get('state') })
    .then((response) => new URL(response.headers.get('location')).searchParams);
  assert.equal((await back({ id_token: 't' })).get('id_token'), 't');
  const lost = await back({ error: 'temporarily_unavailable' });
  assert.equal(lost.get('error'), 'server_error');
  assert.equal(lost.get('state'), asked.state);
});

test('an answer nobody here asked for signs nobody in', async () => {
  const { cookie } = await start('google', WALKTHRU);
  for (const [jar, answer] of [
    [cookie, { id_token: 't', state: 'another' }], [cookie, { id_token: 't' }], ['', { id_token: 't', state: 's' }],
    ['__Host-kv_app_sign_in=%7Bbroken', { id_token: 't', state: 's' }],
  ]) assert.equal((await comeBack(jar, answer)).headers.get('location'), `${ACCOUNTS}/sign-in?error=server_error`);
});

test('the site answers both steps, and the browser\'s own return page stays', async () => {
  const visit = (url, init) => onRequest({
    request: new Request(url, init), env: { ASSETS: { fetch: async () => new Response('PAGE', { headers: { 'content-type': 'text/html' } }) } },
    next: async () => new Response('NEXT'),
  });
  const { url } = await askForSignedAnswer(olderStart('google', WALKTHRU));
  const out = await visit(url);
  assert.match(out.headers.get('location'), /^https:\/\/accounts\.google\.com\//);
  const back = await visit(`${ACCOUNTS}/auth/callback`, {
    method: 'POST',
    headers: { cookie: out.headers.get('set-cookie').split(';')[0], 'content-type': 'application/x-www-form-urlencoded' },
    body: `id_token=t&state=${new URL(out.headers.get('location')).searchParams.get('state')}`,
  });
  assert.match(back.headers.get('location'), /^walkthrough:\/\/auth-callback\?id_token=t&state=/);
  assert.equal(await (await visit(`${ACCOUNTS}/auth/callback`)).text(), 'PAGE');
});
