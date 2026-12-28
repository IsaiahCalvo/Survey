// A delete or a Leave waits a few seconds for its Undo. Closing the window in
// that time used to lose it: the thing was back at the next start.
import test from 'node:test';
import assert from 'node:assert/strict';

const handlers = {};
globalThis.window = { addEventListener: (type, fn) => { handlers[type] = fn; } };
const { afterUndoWindow, isPageLeaving, withLeavingKeepalive } = await import('../src/utils/undoWindow.js');

test('closing the page sends what is still waiting, once, and nothing that was undone', async () => {
  const sent = [];
  afterUndoWindow(() => sent.push('a'), 20);
  const callOff = afterUndoWindow(() => sent.push('b'), 20);
  callOff();
  handlers.pagehide();
  assert.deepEqual(sent, ['a']);
  await new Promise((r) => { setTimeout(r, 40); });
  assert.deepEqual(sent, ['a']);
  handlers.pageshow();
});

test('with the page open it waits its time', async () => {
  const sent = [];
  afterUndoWindow(() => sent.push('a'), 15);
  assert.deepEqual(sent, []);
  await new Promise((r) => { setTimeout(r, 30); });
  assert.deepEqual(sent, ['a']);
});

test('requests outlive the page only while it is leaving, and only small ones', () => {
  const seen = [];
  const send = withLeavingKeepalive((_, init) => seen.push(Boolean(init?.keepalive)));
  send('/x', { method: 'DELETE' });
  handlers.pagehide();
  assert.equal(isPageLeaving(), true);
  send('/x', { method: 'DELETE' });
  send('/x', { method: 'POST', body: 'x'.repeat(70_000) });
  handlers.pageshow();
  send('/x', { method: 'DELETE' });
  assert.deepEqual(seen, [false, true, false, false]);
});
