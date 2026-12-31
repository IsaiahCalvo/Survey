// A page closed while a job came in left half of its sheets, and said nothing (KAL-1053).
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';

const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
const held = new Set();
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: {
  request: async (name, work) => { held.add(name); try { return await work(); } finally { held.delete(name); } },
  query: async () => ({ held: [...held].map((name) => ({ name })) }),
} } });
const here = await import('../src/suite/jobsCutShort.js');
const nextPage = await import('../src/suite/jobsCutShort.js?next-page');
const thirdPage = await import('../src/suite/jobsCutShort.js?third-page');

const store = () => {
  const map = new Map();
  return { map, put: async (_u, id, b) => { map.set(id, b); }, read: async (_u, id) => map.get(id) ?? null, remove: async (_u, id) => { map.delete(id); } };
};
const job = { download: () => {}, walk: { id: 'plot-1', name: 'Tower' }, file: new Blob(['job']) };
const settle = () => new Promise((resolve) => { setTimeout(resolve, 5); });
beforeEach(() => { kept.clear(); held.clear(); });

test('nobody takes a job while its page adds it, and nothing is left when it is in', async () => {
  const files = store();
  const coming = here.holdJobWhileAdding({ userId: 'u', projectId: 'p', walk: job, files });
  await settle();
  assert.equal(await nextPage.takeCutJob('u', { files }), null);
  await coming.end();
  assert.equal(files.map.size + kept.size, 0);
});

test('its page closed: the next open gets the file, the Project and the name', async () => {
  const files = store();
  here.holdJobWhileAdding({ userId: 'u', projectId: 'p', walk: job, files });
  await settle();
  held.clear();
  assert.equal(await nextPage.takeCutJob('someone else', { files }), null);
  const cut = await nextPage.takeCutJob('u', { files });
  assert.deepEqual([cut.projectId, cut.name, cut.again, cut.tries], ['p', 'Tower', true, 1]);
  assert.ok(cut.file instanceof Blob);
  // Added again: the note is new, and `done` leaves it to the page that adds it.
  const again = nextPage.holdJobWhileAdding({ userId: 'u', projectId: 'p', walk: { ...job, cutTries: cut.tries }, files });
  await settle();
  await cut.done();
  assert.equal(files.map.size, 1);
  await again.end();
  assert.equal(files.map.size + kept.size, 0);
});

test('a job that closes the page every time is tried twice, then the person is told', async () => {
  const files = store();
  here.holdJobWhileAdding({ userId: 'u', walk: { ...job, cutTries: 2 }, files });
  await settle();
  held.clear();
  assert.equal((await thirdPage.takeCutJob('u', { files })).again, false);
});

test('a walk from Walkthru needs no file; a job kept for over a week is let go', async () => {
  const files = store();
  here.holdJobWhileAdding({ userId: 'u', walk: { walk: { id: 'w1', name: 'Walk' } }, files });
  await settle();
  held.clear();
  const cut = await thirdPage.takeCutJob('u', { files });
  assert.deepEqual([cut.walkId, cut.file, cut.again], ['w1', null, true]);
  const nextWeek = await thirdPage.takeCutJob('u', { files, now: () => new Date('2099-01-01').getTime() });
  assert.equal(nextWeek, null);
  assert.equal(kept.size, 0);
});
