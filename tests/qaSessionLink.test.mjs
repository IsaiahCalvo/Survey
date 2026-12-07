import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleQaSessionLink } from '../supabase/functions/_shared/qaSessionLink/service.js';

const secret = 'synthetic-token-for-unit-tests-only';
const email = 'tester@example.test';
const redirectTo = 'https://survey-nightly.kalvoe.com/auth/callback';
const actionLink = 'https://auth.example.test/verify';
const hashedToken = 'synthetic-token-hash';

function setup(overrides = {}) {
  const calls = [];
  const config = {
    secret,
    testEmails: ' , TESTER@example.test , secondary@example.test ',
    generateLink: (...args) => {
      calls.push(args);
      return Promise.resolve({ data: { properties: { action_link: actionLink, hashed_token: hashedToken } } });
    },
    ...overrides,
  };

  const send = ({
    method = 'POST',
    authorization = `Bearer ${secret}`,
    body = JSON.stringify({ email, redirectTo }),
  } = {}) => handleQaSessionLink(new Request('https://auth.example.test/functions/v1/qa-session-link', {
    method,
    headers: authorization ? { Authorization: authorization } : {},
    body: method === 'POST' ? body : undefined,
  }), config);

  return { send, calls };
}

async function assertError(response, status, error) {
  assert.equal(response.status, status);
  assert.deepEqual(await response.json(), { error });
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
}

test('QA session link accepts POST and handles preflight without minting credentials', async () => {
  const { send, calls } = setup();
  const preflight = await send({ method: 'OPTIONS', authorization: null });
  assert.equal(preflight.status, 204);
  assert.equal(await preflight.text(), '');
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /authorization/);
  await assertError(await send({ method: 'GET' }), 405, 'method_not_allowed');
  assert.deepEqual(calls, []);
});

test('QA session link fails closed when required configuration is missing', async () => {
  for (const overrides of [
    { secret: undefined }, { secret: 'x'.repeat(31) }, { secret: ' '.repeat(32) },
    { testEmails: undefined }, { testEmails: ' , ' }, { testEmails: '*@example.test' },
    { generateLink: undefined },
  ]) {
    const { send, calls } = setup(overrides);
    await assertError(await send(), 503, 'not_configured');
    assert.deepEqual(calls, []);
  }
});

test('QA session link requires the exact bearer before reading the request body', async () => {
  const { send, calls } = setup();
  for (const authorization of [
    null, secret, `Bearer ${secret.slice(0, -1)}`, `Bearer ${secret}x`, `Bearer x${secret.slice(1)}`, `Basic ${secret}`,
  ]) {
    await assertError(await send({ authorization, body: '{' }), 401, 'unauthorized');
  }
  await assertError(await send({ body: '{' }), 400, 'invalid_json');
  assert.deepEqual(calls, []);
});

test('QA session link trims whitespace around the configured secret', async () => {
  const { send, calls } = setup({ secret: ` ${secret}\t\n` });
  assert.equal((await send()).status, 200);
  assert.deepEqual(calls, [[email, redirectTo]]);
});

test('QA session link rejects bodies with the wrong shape, type, or field size', async () => {
  const { send, calls } = setup();
  for (const invalid of [
    null, [], {}, { email: null, redirectTo }, { email: 42, redirectTo },
    { email: 'x'.repeat(321), redirectTo }, { email, redirectTo: null },
    { email, redirectTo: 'x'.repeat(2049) },
  ]) {
    await assertError(await send({ body: JSON.stringify(invalid) }), 400, 'invalid_body');
  }
  assert.deepEqual(calls, []);
});

test('QA session link accepts only exact entries in the email allowlist', async () => {
  const { send, calls } = setup({ testEmails: 'tester@example.test, *@example.test' });
  for (const unlisted of ['owner@example.test', 'tester+alias@example.test', '*@example.test']) {
    await assertError(await send({
      body: JSON.stringify({ email: unlisted, redirectTo }),
    }), 403, 'email_not_allowed');
  }
  assert.deepEqual(calls, []);
});

test('QA session link rejects redirects outside the allowed HTTPS hosts', async () => {
  const { send, calls } = setup();
  for (const target of [
    '', '/auth', '//survey.kalvoe.com/', 'http://localhost/',
    'http://survey.kalvoe.com/', 'https://survey.kalvoe.com:8443/',
    'https://user@survey.kalvoe.com/', 'https://user:pass@survey.kalvoe.com/',
    'https://survey.kalvoe.com@evil.example/', 'https://survey.kalvoe.com.evil.example/',
    'https://fake.survey.kalvoe.com/', 'https://survey.kalvoe.com./',
  ]) {
    await assertError(await send({
      body: JSON.stringify({ email, redirectTo: target }),
    }), 400, 'invalid_redirect');
  }
  assert.deepEqual(calls, []);
});

test('QA session link returns only the required fields and prohibits caching', async () => {
  const { send, calls } = setup();
  const targets = [
    redirectTo, 'https://nightly.survey-7hm.pages.dev/', 'https://surveytool-nightly.vercel.app/',
    'https://walkthru-nightly.kalvoe.com/', 'https://walkthu-nightly.vercel.app/',
    'https://walkthru-nightly.pages.dev/', 'https://survey.kalvoe.com/',
    'https://walkthru.kalvoe.com/', 'https://plot.kalvoe.com/',
  ];
  for (const target of targets) {
    const response = await send({ body: JSON.stringify({ email: ' Tester@Example.Test ', redirectTo: target }) });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await response.json(), {
      actionLink, hashedToken, verificationType: 'magiclink', email, redirectTo: target,
    });
  }
  assert.deepEqual(calls, targets.map((target) => [email, target]));
});

test('QA session link sanitizes upstream errors and rejects incomplete links', async () => {
  for (const generateLink of [
    async () => ({ error: new Error(hashedToken) }),
    async () => { throw new Error(actionLink); },
    async () => ({ data: { properties: { action_link: actionLink } } }),
  ]) {
    const { send } = setup({ generateLink });
    await assertError(await send(), 502, 'link_generation_failed');
  }
});

test('QA session link uses function-level bearer auth at the gateway', () => {
  const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8');
  assert.match(config, /\[functions\.qa-session-link\]\s*verify_jwt = false/);
});
