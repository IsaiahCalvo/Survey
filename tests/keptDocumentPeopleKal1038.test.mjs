// KAL-1038: with no internet everyone else on a document read "Former member".
import assert from 'node:assert/strict';
import test from 'node:test';

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => { store.set(key, String(value)); },
  removeItem: (key) => { store.delete(key); },
  key: (i) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};
const { listCommentPeople } = await import('../src/services/markComments.js');
const { forgetDocumentPeople } = await import('../src/utils/keptDocumentPeople.js');

const answer = (reply) => ({ rpc: async () => reply });
const online = answer({ data: [{ user_id: 'u1', name: 'Ann Lee', email: 'ann@example.com' }], error: null });
const offline = answer({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' } });
const refused = answer({ data: null, error: { message: 'permission denied', code: '42501' } });

test('names read once are there with no internet, and go at sign-out', async () => {
  await assert.rejects(listCommentPeople(offline, 'doc-1'));
  await listCommentPeople(online, 'doc-1');
  assert.equal((await listCommentPeople(offline, 'doc-1'))[0].name, 'Ann Lee');
  await assert.rejects(listCommentPeople(offline, 'doc-2'));
  await assert.rejects(listCommentPeople(refused, 'doc-1'));
  localStorage.setItem('other', '1');
  forgetDocumentPeople();
  await assert.rejects(listCommentPeople(offline, 'doc-1'));
  assert.equal(localStorage.getItem('other'), '1');
});
