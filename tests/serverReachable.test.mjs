import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canReachServer, createServerWatch } from '../src/utils/serverReachable.js';
import { libraryStatusLine } from '../src/library/libraryStore.js';

test('offline browser answers no without a fetch', async () => {
  let calls = 0;
  assert.equal(await canReachServer('https://x.test', { online: false, fetchImpl: () => { calls += 1; } }), false);
  assert.equal(calls, 0);
});

test('any HTTP answer counts as reachable', async () => {
  let url = '';
  const ok = await canReachServer('https://x.test/', { online: true, fetchImpl: async (u) => { url = u; return { status: 401 }; } });
  assert.equal(ok, true);
  assert.equal(url, 'https://x.test/auth/v1/health');
});

test('a refused connection is not reachable', async () => {
  assert.equal(await canReachServer('https://x.test', { online: true, fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }), false);
});

test('a fetch that never answers gives up', async () => {
  assert.equal(await canReachServer('https://x.test', { online: true, timeoutMs: 20, fetchImpl: () => new Promise(() => {}) }), false);
});

test('the server watch: gone only when the check fails too, back at the first answer', async () => {
  let up = false;
  const watch = createServerWatch({ check: async () => up, retryMs: [5] });
  let changes = 0;
  watch.subscribe(() => { changes += 1; });
  const down = watch.wrap(async () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(down('https://x.test'));
  await watch.ask();
  assert.equal(watch.isGone(), true);
  up = true;
  await new Promise((r) => { setTimeout(r, 40); });
  assert.equal(watch.isGone(), false, 'it asks again by itself');
  await assert.rejects(down('https://x.test'));
  await watch.ask();
  assert.equal(watch.isGone(), false, 'one failed request is not a lost server');
  assert.equal(changes, 2);
});

test('the server watch: a request that hangs asks too, one the app cancelled does not', async () => {
  let checks = 0;
  const watch = createServerWatch({ check: async () => { checks += 1; return false; }, slowMs: 5, retryMs: [60000] });
  let answer;
  const hanging = watch.wrap(() => new Promise((resolve) => { answer = resolve; }))('https://x.test');
  await new Promise((r) => { setTimeout(r, 30); });
  assert.equal(watch.isGone(), true);
  answer({ status: 200 });
  await hanging;
  assert.equal(watch.isGone(), false);
  const stop = new AbortController(); stop.abort();
  await assert.rejects(watch.wrap(async () => { throw new DOMException('x', 'AbortError'); })('https://x.test', { signal: stop.signal }));
  assert.equal(checks, 1);
});

test('Home and Library read the server watch, not only the browser flag', () => {
  const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  assert.match(read('supabaseClient.js'), /serverWatch\.wrap\(withoutFilterAnswers\(withLeavingKeepalive\(checkpointBodyFetch\)\)\)/);
  assert.match(read('home/HubShell.jsx'), /const online = useServerReached\(\)/);
  assert.match(read('library/LibraryScreen.jsx'), /useServerReached\(\)/);
  assert.equal(libraryStatusLine({ status: 'offline', outbox: [] }), 'Offline');
});
