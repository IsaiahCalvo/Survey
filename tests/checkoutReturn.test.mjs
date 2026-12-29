// Coming back from Stripe's checkout said nothing, and ?billing=success stayed
// in the address (KAL-1046).
import test from 'node:test';
import assert from 'node:assert/strict';
import { announcePlan, planStartedText, takeCheckoutReturn } from '../src/utils/checkoutReturn.js';

const page = (href) => {
  const win = { location: { href }, history: { state: { a: 1 }, replaceState(state, _t, url) { win.state = state; win.location.href = new URL(url, href).href; } } };
  return win;
};

test('the checkout answer is read once and leaves the rest of the address', () => {
  const win = page('https://survey.kalvoe.com/?docId=d1&billing=success#p2');
  assert.equal(takeCheckoutReturn(win), 'success');
  assert.equal(win.location.href, 'https://survey.kalvoe.com/?docId=d1#p2');
  assert.deepEqual(win.state, { a: 1 });
  assert.equal(takeCheckoutReturn(win), null);
  assert.equal(takeCheckoutReturn(page('https://survey.kalvoe.com/?billing=cancelled')), 'cancelled');
  assert.equal(takeCheckoutReturn(page('https://survey.kalvoe.com/?billing=other')), null);
});

test('it says trial or plan, and nothing for a plan that is not on', () => {
  assert.equal(planStartedText({ tier: 'pro', status: 'trialing' }), 'Your Pro trial has started. We emailed you the details.');
  assert.equal(planStartedText({ tier: 'enterprise', status: 'active' }), 'Your Enterprise plan is on.');
  assert.equal(planStartedText({ tier: 'pro', status: 'canceled' }), null);
  assert.equal(planStartedText({ tier: 'free', status: 'active' }), null);
  assert.equal(planStartedText(null), null);
});

test('a late notice from Stripe is waited for, then the plan refreshes before it is said', async () => {
  const rows = [null, 'fail', { tier: 'pro', status: 'trialing' }];
  const log = [];
  await announcePlan({
    readPlan: async () => { const row = rows.shift(); if (row === 'fail') throw new Error('offline'); return row; },
    refreshTier: async () => { log.push('refresh'); },
    say: (text) => { log.push(text); },
    wait: async (ms) => { log.push(ms); },
  });
  assert.deepEqual(log, [3000, 3000, 'refresh', 'Your Pro trial has started. We emailed you the details.']);
});

test('a notice that never comes is said plainly, and a closed page says nothing', async () => {
  const said = [];
  const base = { readPlan: async () => null, refreshTier: async () => {}, say: (text) => said.push(text), wait: async () => {} };
  await announcePlan(base);
  assert.deepEqual(said, ['Checkout is done. Your plan turns on in a few minutes.']);
  await announcePlan({ ...base, isCancelled: () => true });
  assert.equal(said.length, 1);
});
