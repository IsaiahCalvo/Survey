import test from 'node:test';
import assert from 'node:assert/strict';
import { isMicrosoftReturn, microsoftGraphAccessToken, microsoftOAuthErrorMessage, microsoftRedirectUriFor } from '../src/utils/microsoftOAuthRouting.js';

test('Teams returns through the canonical registered Microsoft callback', () => {
  assert.equal(microsoftRedirectUriFor(new URL('https://survey.kalvoe.com/teams')), 'https://survey.kalvoe.com/');
  assert.equal(microsoftRedirectUriFor(null), 'https://survey.kalvoe.com/');
});

test('Microsoft consent and expiry errors explain how to reconnect', () => {
  assert.match(microsoftOAuthErrorMessage('consent_required'), /permission again/);
  assert.match(microsoftOAuthErrorMessage('login_required'), /Reconnect/);
  assert.doesNotMatch(microsoftOAuthErrorMessage('raw provider text'), /raw provider text/);
});

test('Graph requests refresh silently near expiration and never send expired tokens', async () => {
  let token = 'original';
  let expiry = 200;
  let refreshes = 0;
  const options = {
    now: () => 100,
    readToken: () => token,
    readExpiry: () => expiry,
    refresh: async () => { refreshes += 1; token = 'rotated'; expiry = 300; },
  };
  assert.equal(await microsoftGraphAccessToken(options), 'original');
  assert.equal(refreshes, 0);
  expiry = 150;
  assert.equal(await microsoftGraphAccessToken(options), 'rotated');
  assert.equal(refreshes, 1);
  expiry = 99;
  await assert.rejects(microsoftGraphAccessToken({ ...options, refresh: async () => false }), { statusCode: 401 });
});

test('#2559: saying no at Microsoft counts as a return, another sign-in error does not', () => {
  assert.equal(isMicrosoftReturn('?code=abc&state=s1', 's1'), true);
  assert.equal(isMicrosoftReturn('?error=access_denied&state=s1', 's1'), true);
  assert.equal(isMicrosoftReturn('?error=access_denied&state=other', 's1'), false);
  assert.equal(isMicrosoftReturn('?error=access_denied', null), false);
  assert.equal(isMicrosoftReturn('?docId=1', 's1'), false);
  assert.match(microsoftOAuthErrorMessage('access_denied'), /declined/);
});
