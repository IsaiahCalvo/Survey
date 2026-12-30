// KAL-1055 round 50: two people send a walk or a job into one Project at the same time. The second send waits, then reads the Project again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEND_STILL_WAITS, inSendTurn } from '../src/suite/sendTurn.js';
import { readLateFiles } from '../src/suite/suiteArrival.js';

/** The Project's turn as the server keeps it. */
function server() {
  let held = null;
  const calls = [];
  return {
    calls,
    get held() { return held; },
    rpc: async (name, { p_token: token }) => {
      calls.push(name);
      if (name === 'end_project_send') { if (held === token) held = null; return { data: null, error: null }; }
      if (held && held !== token) return { data: false, error: null };
      held = token;
      return { data: true, error: null };
    },
  };
}
const soon = () => new Promise((resolve) => { setTimeout(resolve, 1); });

test('the second send starts when the first one has ended, and knows it waited', async () => {
  const client = server();
  const log = [];
  let finish;
  const first = inSendTurn({ client, projectId: 'p', pause: soon, work: async (waited) => { log.push(['first', waited]); await new Promise((resolve) => { finish = resolve; }); log.push(['first ends']); return 1; } });
  await soon();
  let told = 0;
  const second = inSendTurn({ client, projectId: 'p', pause: soon, onWait: () => { told += 1; }, work: async (waited) => { log.push(['second', waited]); return 2; } });
  await soon(); await soon();
  assert.deepEqual(log, [['first', false]]);
  finish();
  assert.deepEqual(await Promise.all([first, second]), [1, 2]);
  assert.deepEqual(log, [['first', false], ['first ends'], ['second', true]]);
  assert.equal(told, 1);
  assert.equal(client.held, null);
});

test('a send that fails gives the turn back', async () => {
  const client = server();
  await assert.rejects(inSendTurn({ client, projectId: 'p', work: async () => { throw new Error('no room'); } }), /no room/);
  assert.equal(client.held, null);
});

test('a server that can’t say never stops a send; a send with no Project asks nobody', async () => {
  for (const rpc of [async () => ({ data: null, error: { code: 'PGRST202' } }), async () => { throw new TypeError('Failed to fetch'); }]) {
    assert.equal(await inSendTurn({ client: { rpc }, projectId: 'p', work: async (waited) => waited }), false);
  }
  const client = server();
  assert.equal(await inSendTurn({ client, projectId: null, work: async () => 'done' }), 'done');
  assert.deepEqual(client.calls, []);
});

test('it does not wait for ever', async () => {
  const client = server();
  await client.rpc('take_project_send', { p_token: 'other' });
  let at = 0;
  await assert.rejects(inSendTurn({ client, projectId: 'p', longest: 9_000, now: () => at, pause: async (ms) => { at += ms; }, work: async () => assert.fail('must not run') }), new RegExp(SEND_STILL_WAITS));
  assert.equal(client.held, 'other');
});

test('after a wait the Project is read again, also when its list of files is the same', async () => {
  let reads = 0;
  const rows = [{ id: 'd1', name: 'Plan.pdf' }];
  const query = (table) => {
    if (table === 'annotation_snapshots') reads += 1;
    const q = { then: (ok, no) => Promise.resolve({ data: table === 'documents' ? rows : [], error: null }).then(ok, no) };
    for (const name of ['select', 'eq', 'is', 'in', 'not', 'order', 'limit']) q[name] = () => q;
    return q;
  };
  const here = { files: [{ id: 'd1', markers: { old: {} } }], linkedTemplates: new Map([['t', 'x']]) };
  const ask = { supabase: { from: query }, projectId: 'p', openDoc: async () => null, here };
  assert.equal(await readLateFiles(ask), here);
  assert.equal(reads, 0);
  const again = await readLateFiles({ ...ask, again: true });
  assert.notEqual(again.files, here.files);
  assert.equal(again.linkedTemplates.get('t'), 'x');
});
