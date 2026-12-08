// #2290: with no signal, every tool call of an offline turn asked the server
// for what Survey learned and failed only after ~7 s, so a quick answer took
// 7 to 15 s. With navigator offline, list() gives the device's copy at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAgentMemoryStore } from '../src/agent/agentMemory.js';

function withOffline(fn) {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const store = new Map();
  const hadStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    configurable: true,
    writable: true,
  });
  return Promise.resolve(fn(store)).finally(() => {
    if (had) Object.defineProperty(globalThis, 'navigator', had); else delete globalThis.navigator;
    if (hadStorage) Object.defineProperty(globalThis, 'localStorage', hadStorage); else delete globalThis.localStorage;
  });
}

test('offline, list() answers from the device at once and never asks the server', () => withOffline(async (local) => {
  let asked = 0;
  const client = { from() { asked += 1; return new Promise(() => {}); } };
  const memory = createAgentMemoryStore(client);
  const row = { id: 'r1', kind: 'name', heard: 'dee one seventeen', means: 'D-1-17' };
  // What the last load with signal kept on this device.
  local.set('survey.agent.memory.v1.p1', JSON.stringify([row]));
  // The server stub never answers, so had list() waited on it this would
  // hang; no clock check (a busy CI runner can't red it).
  const rows = await memory.list('p1');
  assert.equal(asked, 0, 'the server is not asked');
  assert.deepEqual(rows.map((r) => r.means), ['D-1-17']);
}));

test('offline with nothing on the device, list() is empty, at once', () => withOffline(async () => {
  let asked = 0;
  const memory = createAgentMemoryStore({ from() { asked += 1; return new Promise(() => {}); } });
  assert.deepEqual(await memory.list('p2'), []);
  assert.equal(asked, 0);
}));
