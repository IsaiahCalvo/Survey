// A person signs in to Kal Voe. The sign-in server's own address never shows:
// not in the phone's question, an address bar or an email link (KAL-1059).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { answerAccountsAuth } from '../functions/_lib/accountsAuth.js';
import { onRequest } from '../functions/_middleware.js';
import { TEMPLATES } from '../scripts/gen-auth-email-templates.mjs';
import { SIGN_IN_SERVER, kalvoeSignInStart } from '../src/utils/signInStart.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const ACCOUNTS = 'https://accounts.kalvoe.com';
const START = '/auth/v1/authorize?provider=google&redirect_to=https%3A%2F%2Faccounts.kalvoe.com%2Fsign-in%3Fapp%3Dplot&code_challenge=abc&code_challenge_method=s256&prompt=select_account';

/** Asks accounts.kalvoe.com with a sign-in server that answers what the test says. */
async function ask(path, answer, init) {
  const asked = [];
  const response = await answerAccountsAuth(new Request(`${ACCOUNTS}${path}`, init), {
    fetchImpl: async (url, options) => {
      asked.push({ url, options });
      if (answer instanceof Error) throw answer;
      return new Response(null, answer);
    },
  });
  return { asked, status: response?.status, to: response?.headers.get('location'), response };
}
const sendsTo = (location) => ({ status: 302, headers: { location } });

test('a sign-in starts on accounts.kalvoe.com with everything it asked for', () => {
  assert.equal(kalvoeSignInStart(`${SIGN_IN_SERVER}${START}`), `${ACCOUNTS}${START}`);
  for (const other of [
    `http://127.0.0.1:54321${START}`, `https://other.supabase.co${START}`,
    `${SIGN_IN_SERVER}/rest/v1/x`, 'https://accounts.google.com/o/oauth2', 'nonsense', '',
  ]) assert.equal(kalvoeSignInStart(other), other);
});

test('accounts.kalvoe.com asks the server and sends the person on to Google', async () => {
  const google = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=1&state=s';
  const { asked, status, to, response } = await ask(`${START}&evil=1`, sendsTo(google));
  assert.equal(asked[0].url, `${SIGN_IN_SERVER}${START}`, 'only the names it knows are passed on');
  assert.equal(asked[0].options.redirect, 'manual');
  assert.equal(status, 302);
  assert.equal(to, google);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('an email link opens on accounts.kalvoe.com and lands where the server says', async () => {
  const back = 'walkthrough://auth-callback?code=one';
  const link = '/auth/v1/verify?token=pkce_1&type=recovery&redirect_to=walkthrough%3A%2F%2Fauth-callback';
  const { asked, to } = await ask(link, sendsTo(back));
  assert.equal(asked[0].url, `${SIGN_IN_SERVER}${link}`);
  assert.equal(to, back);
  const scanner = await ask(link, sendsTo(back), { method: 'HEAD' });
  assert.equal(scanner.status, 405);
  assert.equal(scanner.asked.length, 0, 'a mail scanner does not use up the link');
});

test('a server that is busy, down or refuses never leaves a dead end', async () => {
  for (const answer of [{ status: 429 }, { status: 503 }, new Error('lost')]) {
    assert.equal((await ask(START, answer)).to, `${SIGN_IN_SERVER}${START}`, 'the browser asks the server itself');
  }
  assert.equal((await ask('/auth/v1/verify?token=t&type=signup', new Error('lost'))).to, `${ACCOUNTS}/sign-in`);
  const refused = new URL((await ask(START, { status: 400 })).to);
  assert.equal(refused.pathname, '/sign-in');
  assert.ok(refused.searchParams.get('error_description'));
  assert.equal(await answerAccountsAuth(new Request(`${ACCOUNTS}/auth/v1/token`)), null, 'nothing else is passed on');
});

test('only accounts.kalvoe.com answers for the server', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, sendsTo('https://accounts.google.com/x'));
  try {
    const visit = (origin) => onRequest({
      request: new Request(`${origin}${START}`), env: { ASSETS: { fetch: async () => new Response('', { status: 404 }) } },
      params: {}, waitUntil() {}, next: async () => new Response('APP'),
    });
    const there = await visit(ACCOUNTS);
    assert.equal(there.status, 302);
    assert.equal(there.headers.get('location'), 'https://accounts.google.com/x');
    assert.ok(there.headers.get('strict-transport-security'));
    assert.notEqual((await visit('https://survey.kalvoe.com')).headers.get('location'), 'https://accounts.google.com/x');
  } finally {
    globalThis.fetch = real;
  }
});

test('no email and no web sign-in shows the server\'s address', () => {
  const kinds = { confirmation: 'signup', invite: 'invite', magic_link: 'magiclink', recovery: 'recovery', email_change: 'email_change' };
  for (const [name, type] of Object.entries(kinds)) {
    const link = `${ACCOUNTS}/auth/v1/verify?token={{ .TokenHash }}&type=${type}&redirect_to={{ .RedirectTo | urlquery }}`;
    assert.ok(TEMPLATES[name].html.includes(`href="${link}"`), name);
  }
  for (const [name, { html }] of Object.entries(TEMPLATES)) {
    assert.doesNotMatch(html, /supabase|ConfirmationURL/i, name);
  }
  const staged = readdirSync(new URL('../debug/email-templates-staged', import.meta.url)).filter((f) => f.endsWith('.html'));
  for (const file of staged) assert.doesNotMatch(read(`debug/email-templates-staged/${file}`), /supabase|ConfirmationURL/i, file);
  const auth = read('src/contexts/AuthContext.jsx');
  assert.equal(auth.match(/auth\.signInWithOAuth\(/g).length, 1, 'one place starts a sign-in on the web');
  assert.match(auth, /window\.location\.assign\(kalvoeSignInStart\(data\.url\)\)/);
});
