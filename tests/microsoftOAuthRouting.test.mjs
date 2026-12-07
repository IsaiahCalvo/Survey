import test from 'node:test';
import assert from 'node:assert/strict';
import { microsoftGraphAccessToken, microsoftOAuthErrorMessage, microsoftRedirectUriFor } from '../src/utils/microsoftOAuthRouting.js';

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
