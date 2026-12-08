// #2293: a mounted document says when its newest role read has settled, so
// a test can wait for the role the document acts on without watching traffic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentRoleRefresh, DOCUMENT_ROLE_SETTLED_EVENT } from '../src/lib/collab/documentRole.js';

test('each newest read reports its answer and the role applied', async () => {
  const answers = ['editor', null, 'viewer'];
  const settled = [];
  let clock = 0;
  const watch = createDocumentRoleRefresh(async () => answers.shift(), () => {}, (s) => settled.push(s), () => ++clock);
  await watch.refresh();
  await watch.refresh();
  await watch.refresh();
  assert.deepEqual(settled, [
    { request: 1, startedAt: 1, answer: 'editor', role: 'editor' },
    { request: 2, startedAt: 2, answer: null, role: 'editor' },
    { request: 3, startedAt: 3, answer: 'viewer', role: 'viewer' },
  ]);
});

test('a read overtaken by a newer one is not reported', async () => {
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  const reads = [() => slow, async () => 'editor'];
  const settled = [];
  const changes = [];
  const watch = createDocumentRoleRefresh(() => reads.shift()(), (role) => changes.push(role), (s) => settled.push(s));
  const first = watch.refresh();
  await watch.refresh();
  release('viewer');
  await first;
  assert.deepEqual(changes, ['editor']);
  assert.equal(settled.length, 1);
  assert.equal(settled[0].request, 2);
  assert.equal(settled[0].role, 'editor');
});

test('no report after dispose, and the callback is optional', async () => {
  const settled = [];
  const watch = createDocumentRoleRefresh(async () => 'owner', () => {}, (s) => settled.push(s));
  const pending = watch.refresh();
  watch.dispose();
  await pending;
  assert.deepEqual(settled, []);
  await createDocumentRoleRefresh(async () => 'owner', () => {}).refresh();
});

test('the event name is fixed', () => {
  assert.equal(DOCUMENT_ROLE_SETTLED_EVENT, 'survey:document-role-settled');
});
