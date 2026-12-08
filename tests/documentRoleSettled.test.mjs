// #2293: a mounted document says when each role read has settled, so a test
// can wait for the role the document acts on without watching traffic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentRoleRefresh, DOCUMENT_ROLE_SETTLED_EVENT } from '../src/lib/collab/documentRole.js';

test('each read reports its reason, answer and the role applied', async () => {
  const answers = ['editor', null, 'viewer'];
  const settled = [];
  let clock = 0;
  const watch = createDocumentRoleRefresh(async () => answers.shift(), () => {}, (s) => settled.push(s), () => ++clock);
  await watch.refresh('focus', 123.5);
  await watch.refresh('poll');
  await watch.refresh();
  assert.deepEqual(settled, [
    { request: 1, reason: 'focus', token: 123.5, startedAt: 1, answer: 'editor', role: 'editor', current: true },
    { request: 2, reason: 'poll', token: null, startedAt: 2, answer: null, role: 'editor', current: true },
    { request: 3, reason: 'call', token: null, startedAt: 3, answer: 'viewer', role: 'viewer', current: true },
  ]);
});

test('the role is applied before the read is reported', async () => {
  const order = [];
  const watch = createDocumentRoleRefresh(async () => 'viewer', (role) => order.push(`change:${role}`), (s) => order.push(`settled:${s.role}:${watch.role}`));
  await watch.refresh('focus');
  assert.deepEqual(order, ['change:viewer', 'settled:viewer:viewer']);
});

test('an overtaken read is reported as not current and its answer is not applied', async () => {
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  const reads = [() => slow, async () => 'editor'];
  const settled = [];
  const changes = [];
  const watch = createDocumentRoleRefresh(() => reads.shift()(), (role) => changes.push(role), (s) => settled.push(s));
  const first = watch.refresh('focus');
  await watch.refresh('poll');
  release('viewer');
  await first;
  assert.deepEqual(changes, ['editor']);
  assert.equal(watch.role, 'editor');
  assert.deepEqual(settled.map((s) => [s.request, s.reason, s.answer, s.role, s.current]), [
    [2, 'poll', 'editor', 'editor', true],
    [1, 'focus', 'viewer', 'editor', false],
  ]);
});

test('a throwing listener does not break refresh, and the role still applies', async () => {
  const changes = [];
  const watch = createDocumentRoleRefresh(async () => 'editor', (role) => changes.push(role), () => { throw new Error('listener'); });
  await assert.doesNotReject(watch.refresh('focus'));
  assert.deepEqual(changes, ['editor']);
});

test('no report after dispose, and the listener is optional', async () => {
  const settled = [];
  const watch = createDocumentRoleRefresh(async () => 'owner', () => {}, (s) => settled.push(s));
  const pending = watch.refresh();
  watch.dispose();
  await pending;
  assert.deepEqual(settled, []);
  await createDocumentRoleRefresh(async () => 'owner', () => {}).refresh();
});

test('a dispose made inside onRoleChange stops the report', async () => {
  const settled = [];
  let watch;
  watch = createDocumentRoleRefresh(async () => 'viewer', () => watch.dispose(), (s) => settled.push(s));
  await watch.refresh('focus');
  assert.deepEqual(settled, []);
});

test('the event name is fixed', () => {
  assert.equal(DOCUMENT_ROLE_SETTLED_EVENT, 'survey:document-role-settled');
});

test('each focus event gets its own token, shared by every listener and written onto the event', async () => {
  const { focusEventRoleToken } = await import('../src/lib/collab/documentRole.js');
  const a = { timeStamp: 5 };
  const b = { timeStamp: 5 };
  const first = focusEventRoleToken(a);
  assert.equal(focusEventRoleToken(a), first);
  assert.equal(a.surveyRoleRefreshToken, first);
  const second = focusEventRoleToken(b);
  assert.notEqual(second, first);
  assert.equal(b.surveyRoleRefreshToken, second);
  assert.equal(focusEventRoleToken(null), null);
});
