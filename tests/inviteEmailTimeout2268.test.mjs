import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { summarizeInviteSend } from '../src/home/inviteSendSummary.js';

const source = (await readFile(new URL('../src/services/shareEmailService.js', import.meta.url), 'utf8'))
  .replace("import { supabase } from '../supabaseClient';", 'const supabase = { functions: { invoke: (...args) => globalThis.invokeInviteFixture(...args) } };')
  .replace("'../utils/accountPlatform.js'", JSON.stringify(new URL('../src/utils/accountPlatform.js', import.meta.url).href));
const { sendInviteEmailSmart } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const input = { token: 'invite-token', kind: 'project', name: 'Sample project' };

test('a stalled email settles as uncertain and offers the existing link', { timeout: 1000 }, async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal;
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected live request'); });
  globalThis.invokeInviteFixture = (_name, options) => {
    signal = options.signal;
    return new Promise(() => {});
  };
  const sending = sendInviteEmailSmart(input);
  t.mock.timers.tick(15_000);
  const result = await sending;
  assert.equal(result.success, false);
  assert.equal(result.deliveryUncertain, true);
  assert.equal(result.retryable, false);
  assert.equal(signal.aborted, true);
  const { items: [item] } = summarizeInviteSend([{ email: 'viewer@example.test', result: { ...result, invite: input } }]);
  assert.equal(item.canCopyLink, true);
  assert.equal(item.canRetry, false);
});

test('a definite email failure keeps the server retry option and success stays confirmed', async () => {
  globalThis.invokeInviteFixture = async () => ({
    error: {
      message: 'Edge Function returned a non-2xx status code',
      context: new Response(JSON.stringify({ error: 'Email provider refused the send', retryable: true }), { status: 422 }),
    },
  });
  const failure = await sendInviteEmailSmart(input);
  assert.equal(failure.success, false);
  assert.equal(failure.retryable, true);
  assert.equal(failure.deliveryUncertain, false);
  assert.equal(failure.error, 'Email provider refused the send');

  globalThis.invokeInviteFixture = async () => ({ data: { sent: true }, error: null });
  assert.equal((await sendInviteEmailSmart(input)).success, true);
});
