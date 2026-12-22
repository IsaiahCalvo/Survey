// #2288: live talk that can't connect (no UDP, a firewall) sat on
// "connecting" for ~19 s and then just ended, with no word why. It must end
// with a message saying it could not connect, and settle the session.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createLiveTalk, CONNECT_WAIT_MS, LIVE_NO_CONNECT_MESSAGE, LIVE_DROPPED_MESSAGE,
} from '../src/agent/liveTalk.js';

function setup({ channelState = 'connecting' } = {}) {
  const events = [];
  const calls = [];
  const timers = [];
  let drop = null;
  let closed = 0;
  const channel = { readyState: channelState, send() {}, onmessage: null, onopen: null, onerror: null, onclose: null };
  const live = createLiveTalk({
    call: async (body) => {
      calls.push(body);
      if (body.action === 'live') return { key: 'ek', calls_url: 'https://example.test/calls', live_id: 'L1', max_seconds: 900 };
      return { ok: true };
    },
    makeToolbox: () => ({ run: async () => ({ content: '{}' }) }),
    onEvent: (e) => events.push(e),
    open: async () => ({ getTracks: () => [{ stop() {} }] }),
    connect: async () => ({ channel, onDrop: (fn) => { drop = fn; }, close: () => { closed += 1; } }),
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimer: () => {},
  });
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return { live, events, calls, timers, channel, drop: () => drop?.(), closed: () => closed, tick };
}

const errors = (events) => events.filter((e) => e.type === 'error');

test('the link failing while connecting ends live talk with a could-not-connect message', async () => {
  const f = setup();
  const started = f.live.start({});
  for (let i = 0; i < 5; i += 1) await f.tick();
  assert.equal(f.live.state, 'connecting');
  f.drop(); // RTCPeerConnection went "failed"
  await started;
  assert.equal(f.live.state, 'off');
  assert.deepEqual(errors(f.events).map((e) => [e.code, e.message]), [['live_unavailable', LIVE_NO_CONNECT_MESSAGE]]);
  assert.ok(f.calls.some((c) => c.action === 'live_end' && c.live_id === 'L1'), 'the session is settled');
  assert.ok(f.closed() >= 1, 'the link is closed');
});

test('a channel that closes before opening says it could not connect', async () => {
  const f = setup();
  const started = f.live.start({});
  for (let i = 0; i < 5; i += 1) await f.tick();
  f.channel.onclose();
  await started;
  assert.equal(errors(f.events)[0]?.message, LIVE_NO_CONNECT_MESSAGE);
});

test('a link that never opens gives up after the connect wait, with the message', async () => {
  const f = setup();
  const started = f.live.start({});
  for (let i = 0; i < 5; i += 1) await f.tick();
  const wait = f.timers.find((t) => t.ms === CONNECT_WAIT_MS);
  assert.ok(wait, 'a connect wait is set');
  assert.ok(CONNECT_WAIT_MS <= 15000);
  wait.fn();
  await started;
  assert.equal(f.live.state, 'off');
  assert.equal(errors(f.events)[0]?.message, LIVE_NO_CONNECT_MESSAGE);
});

test('a link that drops once live says so', async () => {
  const f = setup({ channelState: 'open' });
  await f.live.start({});
  assert.equal(f.live.state, 'on');
  f.drop();
  await f.tick();
  assert.equal(f.live.state, 'off');
  assert.deepEqual(errors(f.events).map((e) => e.code), ['live_dropped']);
  assert.equal(errors(f.events)[0].message, LIVE_DROPPED_MESSAGE);
});

test('hanging up yourself shows no error', async () => {
  const f = setup({ channelState: 'open' });
  await f.live.start({});
  await f.live.stop();
  f.drop(); // the closed link reports "closed" after a hang-up
  await f.tick();
  assert.equal(errors(f.events).length, 0);
});

test('hanging up while it is still connecting shows no error', async () => {
  const f = setup();
  const started = f.live.start({});
  for (let i = 0; i < 5; i += 1) await f.tick();
  const stopped = f.live.stop();
  f.channel.onclose?.(); // closing the link closes its channel
  await Promise.all([started, stopped]);
  assert.equal(f.live.state, 'off');
  assert.equal(errors(f.events).length, 0);
});

// Recheck on PR 2297: the message came 18 to 19 s after the tap. The wait
// must start at the tap, and the message must not wait on live_end.
test('the connect wait starts at the tap, before the mic and the session, and covers them', async () => {
  const events = [];
  const timers = [];
  let openMic = null;
  const live = createLiveTalk({
    call: async () => ({ key: 'ek', calls_url: 'https://example.test/calls', live_id: 'L1', max_seconds: 900 }),
    makeToolbox: () => ({ run: async () => ({ content: '{}' }) }),
    onEvent: (e) => events.push(e),
    open: () => new Promise((resolve) => { openMic = resolve; }),
    connect: async () => { throw new Error('not reached'); },
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimer: () => {},
  });
  const started = live.start({});
  const wait = timers.find((t) => t.ms === CONNECT_WAIT_MS);
  assert.ok(wait, 'set at the tap, while the mic is still opening');
  wait.fn(); // the mic prompt sat there for the whole wait
  assert.equal(live.state, 'off');
  assert.deepEqual(errors(events).map((e) => e.message), [LIVE_NO_CONNECT_MESSAGE]);
  openMic({ getTracks: () => [{ stop() {} }] });
  await started;
  assert.equal(errors(events).length, 1, 'said once');
});

test('the message shows before the session is settled on the server', async () => {
  const events = [];
  let endCalled = false;
  let finishEnd = null;
  const channel = { readyState: 'connecting', send() {}, onmessage: null, onopen: null, onerror: null, onclose: null };
  let drop = null;
  const live = createLiveTalk({
    call: (body) => {
      if (body.action === 'live') return Promise.resolve({ key: 'ek', calls_url: 'https://example.test/calls', live_id: 'L1', max_seconds: 900 });
      endCalled = true;
      return new Promise((resolve) => { finishEnd = resolve; }); // live_end is slow
    },
    makeToolbox: () => ({ run: async () => ({ content: '{}' }) }),
    onEvent: (e) => events.push(e),
    open: async () => ({ getTracks: () => [{ stop() {} }] }),
    connect: async () => ({ channel, onDrop: (fn) => { drop = fn; }, close: () => {} }),
    setTimer: () => 1,
    clearTimer: () => {},
  });
  const started = live.start({});
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setTimeout(r, 0));
  drop();
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setTimeout(r, 0));
  assert.ok(endCalled, 'live_end was asked');
  assert.deepEqual(errors(events).map((e) => e.message), [LIVE_NO_CONNECT_MESSAGE], 'shown while live_end is still out');
  finishEnd({ ok: true });
  await started;
});

test('a refused microphone says to allow it, not the browser\'s own words', async () => {
  const events = [];
  const live = createLiveTalk({
    call: async () => { throw new Error('the server is not asked'); },
    makeToolbox: () => ({}),
    onEvent: (e) => events.push(e),
    open: async () => { throw Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }); },
  });
  await live.start({});
  assert.equal(events.find((e) => e.type === 'error').message, 'Allow the microphone to use Live talk.');
});
