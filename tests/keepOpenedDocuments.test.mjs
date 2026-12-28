/* The desktop app keeps every document you open on that computer (KAL-993). */
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { createOfflineDocuments } from '../src/services/offlineDocuments.js';
import { keepOpenedDocument } from '../src/services/keepOpenedDocuments.js';

let clock = 0;
const store = () => createOfflineDocuments({ indexedDb: new IDBFactory(), timeoutMs: 2000, now: () => (clock += 1) });
const row = (n) => ({ id: `doc-${n}`, name: `${n}.pdf`, file_path: `a/${n}.pdf` });
const pdf = (size) => new Blob([new Uint8Array(size).fill(7)]);
const open = (s, n, size = 100, more = {}) => keepOpenedDocument({
  actorId: 'a', path: `a/${n}.pdf`, blob: pdf(size), store: s,
  fetchRow: async () => row(n), fetchStamp: async () => `v-${n}`,
  isHeld: () => false, unsent: () => ({}), ...more,
});

test('an opened document is kept with its version, and asked about only once', async () => {
  const s = store();
  let asked = 0;
  const fetchRow = async () => { asked += 1; return row(1); };
  assert.equal(await open(s, 1, 100, { fetchRow }), true);
  assert.equal(await open(s, 1, 100, { fetchRow }), true);
  assert.equal(asked, 1);
  const copy = await s.readByPath('a', 'a/1.pdf');
  assert.equal(copy.bytes.byteLength, 100);
  assert.equal(copy.stamp, 'v-1');
});

test('past the budget the copy opened longest ago goes first', async () => {
  const s = store();
  for (const n of [1, 2, 3]) await open(s, n, 100, { budgetBytes: 300 });
  await open(s, 1, 100, { budgetBytes: 300 }); // opened again: now 2 is the oldest
  await open(s, 4, 100, { budgetBytes: 300 });
  assert.deepEqual([1, 2, 3, 4].filter((n) => s.isPinned('a', `doc-${n}`)), [1, 3, 4]);
});

test('a copy switched on by hand, held, or with unsent marks never goes', async () => {
  const s = store();
  await s.pin({ actorId: 'a', row: row(1), bytes: pdf(100), auto: false });
  await open(s, 2);
  await open(s, 3);
  await open(s, 4);
  await open(s, 5, 100, {
    budgetBytes: 100, isHeld: (id) => id === 'doc-2', unsent: () => ({ 'doc-3': { copy: true } }),
  });
  assert.deepEqual([1, 2, 3, 4, 5].filter((n) => s.isPinned('a', `doc-${n}`)), [1, 2, 3, 5]);
});

test('a new file never replaces the copy that unsent marks were drawn on', async () => {
  const s = store();
  await open(s, 1);
  const next = { path: 'a/1-new.pdf', fetchRow: async () => ({ ...row(1), file_path: 'a/1-new.pdf' }) };
  assert.equal(await open(s, 1, 50, { ...next, unsent: () => ({ 'doc-1': { copy: true } }) }), false);
  assert.equal((await s.readByPath('a', 'a/1.pdf')).bytes.byteLength, 100);
  assert.equal(await open(s, 1, 50, next), true);
  assert.equal((await s.readByPath('a', 'a/1-new.pdf')).bytes.byteLength, 50);
});

test('nothing is kept for a file too big, a visitor, or a document that moved on', async () => {
  const s = store();
  assert.equal(await open(s, 1, 100, { maxFileBytes: 50 }), false);
  assert.equal(await open(s, 1, 100, { actorId: null }), false);
  assert.equal(await open(s, 1, 100, { fetchRow: async () => null }), false);
  assert.equal(await open(s, 1, 100, { fetchRow: async () => { throw new Error('Failed to fetch'); } }), false);
  assert.equal(s.isPinned('a', 'doc-1'), false);
});

test('a refresh keeps the mark that a copy was kept by itself', async () => {
  const s = store();
  await open(s, 1);
  await s.pin({ actorId: 'a', row: row(1), bytes: pdf(120), stamp: 'v2' });
  assert.equal(s.pinnedPathEntry('a', 'a/1.pdf').auto, true);
  await s.pin({ actorId: 'a', row: row(1), bytes: pdf(120), stamp: 'v2', auto: false });
  assert.equal(s.pinnedPathEntry('a', 'a/1.pdf').auto, false);
});

test('a file opened from this computer is kept after its upload, as a downloaded one is', () => {
  const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
  const hook = read('hooks/useDatabase.js');
  assert.match(hook, /if \(opened\) keepOnThisComputer\(user\.id, filePath, file\);\s*return filePath;/);
  assert.match(hook, /if \(opened\) keepOnThisComputer\(actorId, filePath, blob\);/);
  assert.equal(read('Dashboard.jsx').match(/objectPath: resolvedDoc\.file_path, opened: open(AfterUpload|edBeforeStored) \}/g)?.length, 2);
});
