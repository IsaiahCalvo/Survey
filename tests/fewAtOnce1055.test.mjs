// KAL-1055: a job of many drawings waited for the network one drawing after the other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fewAtOnce, readAhead, savesBehind } from '../supabase/functions/_shared/suite/fewAtOnce.js';

const after = (ms, value) => new Promise((done) => { setTimeout(() => done(value), ms); });

test('a few run at a time, and the answers keep the order of the list', async () => {
  let now = 0;
  let most = 0;
  const out = await fewAtOnce([5, 4, 3, 2, 1, 0], async (n, at) => {
    now += 1;
    most = Math.max(most, now);
    await after(n * 3);
    now -= 1;
    return `${at}:${n}`;
  }, 3);
  assert.equal(most, 3);
  assert.deepEqual(out, ['0:5', '1:4', '2:3', '3:2', '4:1', '5:0']);
  assert.deepEqual(await fewAtOnce(null, () => assert.fail()), []);
  assert.deepEqual(await fewAtOnce(new Map([['a', 1]]), async ([key, n]) => key + n), ['a1']);
});

test('when one fails no new one starts, and those that run are done before the error is thrown', async () => {
  const done = [];
  await assert.rejects(fewAtOnce([1, 2, 3, 4], async (n) => {
    if (n === 1) throw new Error('no net');
    await after(10);
    done.push(n);
  }, 2), /no net/);
  assert.deepEqual(done, [2]);
});

test('readAhead reads the next ones early and gives them in order', async () => {
  const started = [];
  const got = [];
  for await (const [item, value] of readAhead(['a', 'b', 'c', 'd'], async (one) => { started.push(one); await after(one === 'a' ? 15 : 1); return one.toUpperCase(); }, 2)) {
    if (item === 'a') assert.deepEqual(started, ['a', 'b']);
    got.push([item, value]);
  }
  assert.deepEqual(got, [['a', 'A'], ['b', 'B'], ['c', 'C'], ['d', 'D']]);
  await assert.rejects(async () => { for await (const one of readAhead([1], async () => { throw new Error('gone'); })) assert.fail(one); }, /gone/);
});

test('saves go on behind, one at a time for one document, and an error is kept until it is asked for', async () => {
  const saves = savesBehind(2);
  const log = [];
  const save = (name, ms) => async () => { log.push(`+${name}`); await after(ms); log.push(`-${name}`); };
  await saves.add('a', save('a', 20));
  await saves.add('b', save('b', 5));
  assert.deepEqual(log, ['+a', '+b']);
  await saves.add('c', save('c', 1)); // waits for room
  assert.deepEqual(log.slice(0, 4), ['+a', '+b', '-b', '+c']);
  await saves.of('a');
  assert.ok(log.includes('-a'));
  await saves.add('a', async () => { throw new Error('no net'); });
  await saves.all();
  assert.throws(() => saves.check(), /no net/);
});
