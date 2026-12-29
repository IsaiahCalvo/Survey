// Home names the pages a drawing has now, not the ones it was uploaded with (#2576).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { followDocumentPageCounts, saveDocumentPageCount } from '../src/services/documentPageCount.js';

function fakeClient(answer) {
  const sent = [];
  return { sent, from: (table) => ({ update: (patch) => ({ eq: async (_c, id) => { sent.push([table, id, patch]); return answer(); } }) }) };
}

test('the new count reaches the row and the lists on screen', async () => {
  const client = fakeClient(() => ({ error: null }));
  let rows = [{ id: 'a', page_count: 3 }, { id: 'b', page_count: 1 }];
  const stop = followDocumentPageCounts((change) => { rows = change(rows); });
  await saveDocumentPageCount(client, 'a', 2);
  assert.deepEqual(rows, [{ id: 'a', page_count: 2 }, { id: 'b', page_count: 1 }]);
  const same = rows;
  await saveDocumentPageCount(client, 'a', 2);
  assert.equal(rows, same, 'no change, no redraw');
  stop();
  assert.deepEqual(client.sent[0], ['documents', 'a', { page_count: 2 }]);
  await saveDocumentPageCount(client, 'a', 0);
  assert.equal(client.sent.length, 2);
});

test('offline, only the last count is sent when the connection is back', async () => {
  let online = null;
  globalThis.window = { addEventListener: (_n, fn) => { online = fn; } };
  try {
    let up = false;
    const client = fakeClient(() => ({ error: up ? null : { message: 'Failed to fetch', code: '' } }));
    await saveDocumentPageCount(client, 'a', 4);
    await saveDocumentPageCount(client, 'a', 5);
    up = true;
    client.sent.length = 0;
    online();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(client.sent, [['documents', 'a', { page_count: 5 }]]);
  } finally { delete globalThis.window; }
});

test('the viewer saves it when the number of pages changes, not for a turn or a device file', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /if \(pagesBefore\?\.length !== pages\.length && !isDeviceDocumentId\(file\?\.id\)\) saveDocumentPageCount\(/);
});

test('a count that could not be saved is sent at the next start (KAL-1044)', async () => {
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  try {
    await saveDocumentPageCount(fakeClient(() => ({ error: { message: 'Failed to fetch', code: '' } })), 'closed', 2);
    assert.equal(kept.get('survey_page_counts_waiting'), '{"closed":2}');
    // A new start knows nothing but what is kept.
    const fresh = await import('../src/services/documentPageCount.js?next-start');
    const client = fakeClient(() => ({ error: null }));
    fresh.followDocumentPageCounts(() => {}, client)();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(client.sent, [['documents', 'closed', { page_count: 2 }]]);
    assert.equal(kept.size, 0);
  } finally { delete globalThis.localStorage; }
});
