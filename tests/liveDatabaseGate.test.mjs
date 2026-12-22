import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  LIMITS, bringBack, checkBefore, makeProbe, makeRestart, waitUntilUp,
} from '../scripts/live-database-gate.mjs';

const good = { ok: true, status: 200, ms: 200 };
const slow = { ok: true, status: 200, ms: 9_000 };
const down = { ok: false, status: 503, ms: 100 };

// A clock that only sleeping moves, and an API that gives `answer(time)`.
function world(answer) {
  const w = { time: 0, restarts: [], log: () => {} };
  w.now = () => w.time;
  w.sleep = async (ms) => { w.time += ms; };
  w.probe = async () => answer(w.time, w.restarts);
  w.restart = async () => { w.restarts.push(w.time); };
  return w;
}

test('a quick database lets the migration run at once', async () => {
  const w = world(() => good);
  assert.equal(await checkBefore(w), true);
  assert.equal(w.time, 0);
});

test('a slow or failing database holds the migration', async () => {
  for (const answer of [slow, down]) {
    const w = world(() => answer);
    assert.equal(await checkBefore(w), false);
    assert.equal(w.time, LIMITS.beforeRestMs * (LIMITS.beforeRounds - 1));
  }
});

test('one slow moment that passes does not hold it', async () => {
  const w = world((time) => (time < LIMITS.beforeRestMs ? slow : good));
  assert.equal(await checkBefore(w), true);
});

test('up means several good answers in a row, not one', async () => {
  let call = 0;
  const w = world(() => { call += 1; return call % 2 ? good : down; });
  assert.equal(await waitUntilUp({ ...w, forMs: 60_000 }), false);
});

test('a table map read that ends in time needs no restart', async () => {
  const w = world((time) => (time < 60_000 ? down : good));
  assert.equal(await bringBack({ ...w, mayRestart: true }), 'up');
  assert.deepEqual(w.restarts, []);
});

test('an API that answers nothing is restarted once, after the wait', async () => {
  const w = world((time, restarts) => (restarts.length && time > restarts[0] + 90_000 ? good : down));
  assert.equal(await bringBack({ ...w, mayRestart: true }), 'restarted');
  assert.equal(w.restarts.length, 1);
  assert.ok(w.restarts[0] >= LIMITS.afterMs);
});

test('a restart that does not help is not tried again', async () => {
  const w = world(() => down);
  assert.equal(await bringBack({ ...w, mayRestart: true }), 'down');
  assert.equal(w.restarts.length, 1);
});

test('no restart without leave, and none while some calls get through', async () => {
  const off = world(() => down);
  assert.equal(await bringBack({ ...off, mayRestart: false }), 'down');
  assert.deepEqual(off.restarts, []);

  let call = 0;
  const some = world(() => { call += 1; return call % 2 ? good : down; });
  assert.equal(await bringBack({ ...some, mayRestart: true }), 'slow');
  assert.deepEqual(some.restarts, []);
});

test('the probe reads an answer, an error and no answer', async () => {
  const at = (fetchImpl) => makeProbe({ url: 'https://x', key: 'k', fetchImpl, now: () => 0 })();
  assert.equal((await at(async () => new Response('[]'))).ok, true);
  assert.deepEqual(await at(async () => new Response('{}', { status: 503 })), { ok: false, status: 503, ms: 0 });
  assert.deepEqual(await at(async () => { throw new Error('timed out'); }), { ok: false, status: 0, ms: 0 });
});

test('a refused restart fails loudly', async () => {
  const restart = makeRestart({ projectRef: 'x', token: 't', fetchImpl: async () => new Response('', { status: 403 }) });
  await assert.rejects(restart, /HTTP 403/);
});

test('the deploy checks before its migrations and waits after them', () => {
  const deploy = readFileSync('.github/workflows/deploy-production.yml', 'utf8');
  const order = ['live-database-gate.mjs before', 'supabase db push --linked --yes', 'live-database-gate.mjs after', 'supabase functions deploy --project-ref']
    .map((words) => deploy.indexOf(words));
  assert.ok(order.every((at) => at > 0));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  const monitor = readFileSync('.github/workflows/monitor.yml', 'utf8');
  assert.match(monitor, /probe "Data API"/);
  assert.match(monitor, /live-database-gate\.mjs recover/);
});
