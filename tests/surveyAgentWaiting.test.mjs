import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dropWaiting, keepWaiting, loadWaiting } from '../src/agent/waitingStore.js';

test('waiting messages are kept per document, in order, audio included, until sent', async () => {
  const clip = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' });
  await keepWaiting({ id: 'w-a', docKey: 'doc-1', said: 'D-117 lock installed', createdAt: 1_000 + Date.now() });
  await keepWaiting({ id: 'w-b', docKey: 'doc-1', clip, durationMs: 2400, createdAt: 2_000 + Date.now() });
  await keepWaiting({ id: 'w-c', docKey: 'doc-2', said: 'other document' });
  const rows = await loadWaiting('doc-1');
  assert.deepEqual(rows.map((r) => r.id), ['w-a', 'w-b']);
  assert.equal(rows[1].durationMs, 2400);
  assert.equal(rows[1].clip.size, 3);
  await dropWaiting('w-a');
  assert.deepEqual((await loadWaiting('doc-1')).map((r) => r.id), ['w-b']);
  assert.deepEqual(await loadWaiting(null), []);
});

test('a message waiting over a week is dropped, not sent by surprise', async () => {
  await keepWaiting({ id: 'w-old', docKey: 'doc-3', said: 'last month', createdAt: Date.now() - 8 * 24 * 60 * 60 * 1000 });
  await keepWaiting({ id: 'w-new', docKey: 'doc-3', said: 'today' });
  assert.deepEqual((await loadWaiting('doc-3')).map((r) => r.id), ['w-new']);
  assert.deepEqual((await loadWaiting('doc-3')).map((r) => r.id), ['w-new']);
});

test('#2209: files attached to a waiting message are kept with its words, and a kept row holds its place in line', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' });
  const at = Date.now();
  await keepWaiting({ id: 'w-1', docKey: 'doc-4', said: 'put this on D-117', files: [{ file, kind: 'photo', name: 'frame.png' }], createdAt: at });
  await keepWaiting({ id: 'w-2', docKey: 'doc-4', said: 'undo that', createdAt: at + 5 });
  await keepWaiting({ id: 'w-1', docKey: 'doc-4', said: 'put this on D-117', files: [{ file, kind: 'photo', name: 'frame.png' }], createdAt: at });
  const rows = await loadWaiting('doc-4');
  assert.deepEqual(rows.map((r) => r.id), ['w-1', 'w-2']);
  assert.deepEqual([rows[0].files[0].name, rows[0].files[0].file.size], ['frame.png', 4]);
  // The panel keeps the files whatever is attached, and gives them back with new ids.
  const panel = readFileSync(new URL('../src/components/SurveyAgentPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /keepWaiting\(\{ \.\.\.row, files \}\)/);
  assert.match(panel, /attachmentsRef\.current\.set\(id, \{ file, kind, name \}\);\s+return \{ id, kind, name \};/);
});
