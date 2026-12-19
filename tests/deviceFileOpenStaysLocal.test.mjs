import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

// KAL-658: a file kept only on this device (a visitor's, or device-files) has
// no server row, so opening it never sends its id to the server. With
// home-columns on, recordDocumentOpened used to POST rpc/mark_document_opened
// for a visitor's device- file (visitor-no-account E2E caught the leak).
test('opening a device- file stamps Last opened locally and never calls the server', async () => {
  const src = await readFile(new URL('../src/home/homeLibraryData.js', import.meta.url), 'utf8');
  const start = src.indexOf('export function recordDocumentOpened(');
  assert.ok(start >= 0, 'recordDocumentOpened is exported');
  const body = src.slice(start, src.indexOf('\n}\n', start));
  const local = body.indexOf("startsWith('device-')");
  const bail = body.indexOf('if (local) { emit({ documentId, at }); return; }');
  const rpc = body.indexOf("client.rpc('mark_document_opened'");
  assert.ok(local >= 0, 'device- ids are recognised');
  assert.ok(bail > local, 'a device- file returns after the local stamp');
  assert.ok(rpc > bail, 'the server call comes only after the device- return');
});
