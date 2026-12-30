// KAL-1055: a link keeps the id it was made with. A drawing with a newer version opens that version, one in Archive says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { archivedLinkWords, whereDocumentIs } from '../src/utils/linkedDocument.js';
import { onDocumentLink, openLinkedDocument } from '../src/utils/documentLink.js';

const server = (rows, error = null) => ({
  from: () => ({ select: () => ({ eq: (_key, id) => ({ maybeSingle: async () => ({ data: error ? null : rows.find((row) => row.id === id) || null, error }) }) }) }),
});

test('an old link opens the version in use', async () => {
  const rows = [{ id: 'one', superseded_by: 'two' }, { id: 'two', superseded_by: 'three' }, { id: 'three', superseded_by: null }];
  assert.deepEqual(await whereDocumentIs(server(rows), 'one'), { state: 'here', row: rows[2] });
  assert.deepEqual(await whereDocumentIs(server(rows), 'three'), { state: 'here', row: rows[2] });
});

test('a drawing in Archive is found there, also by the link to its first version', async () => {
  const rows = [{ id: 'one', superseded_by: 'two' }, { id: 'two', superseded_by: null, user_archived_at: '2026-12-30' }];
  assert.deepEqual(await whereDocumentIs(server(rows), 'one'), { state: 'archive', row: rows[1] });
});

test('a drawing that is gone is said to be gone, and one the server says nothing about is not', async () => {
  assert.deepEqual(await whereDocumentIs(server([]), 'one'), { state: 'gone' });
  assert.deepEqual(await whereDocumentIs(server([{ id: 'one', superseded_by: 'one' }]), 'one'), { state: 'gone' });
  assert.deepEqual(await whereDocumentIs(server([], { code: '22P02' }), 'not-an-id'), { state: 'gone' });
  await assert.rejects(whereDocumentIs(server([], new Error('Failed to fetch')), 'one'), /Failed to fetch/);
});

test('only its owner is offered to restore it, and not when its project went too', () => {
  const row = { name: 'Level 1', user_id: 'ann' };
  assert.deepEqual(archivedLinkWords(row, 'ann'), { words: '“Level 1” is in Archive.', canRestore: true });
  assert.match(archivedLinkWords(row, 'bob').words, /Ask its owner to restore it/);
  assert.equal(archivedLinkWords(row, 'bob').canRestore, false);
  assert.match(archivedLinkWords({ ...row, archive_group_id: 'group' }, 'ann').words, /Restore the project/);
});

test('a link asks again until the document list is in, once, and can be stopped', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const asked = [];
  let ready = false;
  const off = onDocumentLink(({ documentId }) => { asked.push(documentId); return ready; });
  let done = 0;
  openLinkedDocument('one', { wait: 0, onAsked: () => { done += 1; } });
  t.mock.timers.tick(0);
  assert.deepEqual([asked.length, done], [1, 0]);
  ready = true;
  t.mock.timers.tick(1000);
  t.mock.timers.tick(5000);
  assert.deepEqual([asked.length, done], [2, 1]);
  openLinkedDocument('two')();
  t.mock.timers.tick(5000);
  assert.equal(asked.length, 2);
  off();
});
