import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { withSignedInGuard } from '../src/utils/signedInRequestGuard.js';
import { createServerWatch } from '../src/utils/serverReachable.js';

const REST = 'https://db.example.test/rest/v1/projects';
const KEY = 'public-key';
const stranger = { headers: { authorization: `Bearer ${KEY}` } };
const signIn = (offset) => JSON.stringify({ access_token: 'mine', refresh_token: 'renew', expires_at: Math.floor(Date.now() / 1000) + offset });

test('a read held back by a sign-in that ran out finds out that the server is back', async () => {
  let up = false;
  let checks = 0;
  // The watch's own next try is an hour away.
  const watch = createServerWatch({ check: async () => { checks += 1; return up; }, retryMs: [3_600_000] });
  const sent = [];
  const guarded = withSignedInGuard(watch.wrap(async (input) => { sent.push(input); return new Response('[]'); }), {
    publicKey: KEY,
    readItem: () => signIn(-3600),
    onHeldBack: () => { if (watch.isGone()) void watch.ask(); },
  });
  await watch.ask();
  assert.equal(watch.isGone(), true);

  await assert.rejects(guarded(REST, stranger), /Failed to fetch/);
  await watch.ask();
  assert.equal(watch.isGone(), true);

  up = true;
  const before = checks;
  const back = new Promise((resolve) => { watch.subscribe(resolve); });
  await assert.rejects(guarded(REST, stranger), /Failed to fetch/);
  await back;
  assert.equal(watch.isGone(), false);
  assert.equal(checks, before + 1);

  // With the server there, a held-back read asks nothing.
  await assert.rejects(guarded(REST, stranger), /Failed to fetch/);
  assert.equal(checks, before + 1);
  assert.deepEqual(sent, []);
});

test('the app\'s own client is wired that way', () => {
  const source = readFileSync(new URL('../src/supabaseClient.js', import.meta.url), 'utf8');
  assert.match(source, /onHeldBack: \(\) => \{ if \(serverWatch\.isGone\(\)\) void serverWatch\.ask\(\); \}/);
});
