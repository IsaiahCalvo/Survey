import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AGENT_TEST_EMAIL,
  agentSignInUrl,
  handleAgentSignInLink,
} from '../supabase/functions/_shared/agentSignInLink/service.js';

function setup(overrides = {}) {
  const linkCalls = [];
  const mail = [];
  const deps = {
    generateLink: (email) => {
      linkCalls.push(email);
      return Promise.resolve({ data: { properties: { hashed_token: 'synthetic-hash' } } });
    },
    sendMail: (message) => {
      mail.push(message);
      return Promise.resolve(true);
    },
    rateLimit: () => Promise.resolve(0),
    ...overrides,
  };
  const send = (query = '?app=walkthru', method = 'GET') => handleAgentSignInLink(
    new Request(`https://fn.example.test/functions/v1/agent-sign-in-link${query}`, { method }),
    deps,
  );
  return { send, linkCalls, mail };
}

test('mails a Walkthru link to the agent inbox and never returns the link', async () => {
  const { send, linkCalls, mail } = setup();
  const response = await send();
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body, { sent: true, to: AGENT_TEST_EMAIL, app: 'walkthru' });
  assert.ok(!JSON.stringify(body).includes('synthetic-hash'));
  assert.deepEqual(linkCalls, [AGENT_TEST_EMAIL]);
  assert.equal(mail.length, 1);
  assert.equal(mail[0].to, AGENT_TEST_EMAIL);
  assert.ok(mail[0].htmlContent.includes(
    'https://walkthru.kalvoe.com/auth/callback?token_hash=synthetic-hash&amp;type=magiclink&amp;next=%2F',
  ));
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});

test('POST works the same as GET', async () => {
  const { send } = setup();
  assert.equal((await send('?app=walkthru', 'POST')).status, 200);
});

test('takes the app from a POST body too', async () => {
  const mail = [];
  const response = await handleAgentSignInLink(new Request('https://fn.example.test/functions/v1/agent-sign-in-link', {
    method: 'POST',
    body: JSON.stringify({ app: 'walkthru', email: 'someone@example.com' }),
  }), {
    generateLink: () => Promise.resolve({ data: { properties: { hashed_token: 'h' } } }),
    sendMail: (m) => { mail.push(m); return Promise.resolve(true); },
    rateLimit: () => Promise.resolve(0),
  });
  assert.equal(response.status, 200);
  assert.equal(mail[0].to, AGENT_TEST_EMAIL);
});

test('builds the sign-in address on the app itself', () => {
  const url = new URL(agentSignInUrl('walkthru', 'h1'));
  assert.equal(url.origin, 'https://walkthru.kalvoe.com');
  assert.equal(url.pathname, '/auth/callback');
  assert.equal(url.searchParams.get('token_hash'), 'h1');
  assert.equal(url.searchParams.get('type'), 'magiclink');
});

test('refuses an app it cannot sign in to, without making a link', async () => {
  const { send, linkCalls } = setup();
  for (const query of ['', '?app=evil', '?app=__proto__', '?app=toString']) {
    const response = await send(query);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'unknown_app');
  }
  assert.equal(linkCalls.length, 0);
});

test('only ever mails the agent inbox, whatever the request says', async () => {
  const { send, linkCalls, mail } = setup();
  await send('?app=walkthru&email=someone@example.com&to=someone@example.com');
  assert.deepEqual(linkCalls, [AGENT_TEST_EMAIL]);
  assert.equal(mail[0].to, AGENT_TEST_EMAIL);
});

test('stops when the rate limit is reached or unavailable', async () => {
  const limited = setup({ rateLimit: () => Promise.resolve(42) });
  const response = await limited.send();
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '42');
  assert.equal(limited.linkCalls.length, 0);

  const down = setup({ rateLimit: () => Promise.reject(new Error('db')) });
  assert.equal((await down.send()).status, 503);
});

test('reports a failed link or mail without detail', async () => {
  const noLink = setup({ generateLink: () => Promise.resolve({ error: { message: 'boom', hashed_token: 'x' } }) });
  const a = await noLink.send();
  assert.equal(a.status, 502);
  assert.deepEqual(await a.json(), { error: 'link_generation_failed' });

  const noMail = setup({ sendMail: () => Promise.resolve(false) });
  const b = await noMail.send();
  assert.equal(b.status, 502);
  assert.deepEqual(await b.json(), { error: 'email_failed' });
});

test('says so when it is not configured, and refuses other methods', async () => {
  const { send } = setup({ sendMail: undefined });
  assert.equal((await send()).status, 503);
  const { send: send2 } = setup();
  assert.equal((await send2('?app=walkthru', 'DELETE')).status, 405);
});
