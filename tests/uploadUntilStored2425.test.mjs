// #2425: an open document's upload that was cut off is tried again by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { anyFileOnlyInTab, fileNotStored, fileNotStoredWords, subscribeFilesNotStored, uploadUntilStored } from '../src/services/uploadUntilStored.js';
import { getSyncStatusViewModel } from '../src/utils/syncStatusViewModel.js';
import { isNetworkFailure } from '../src/services/offlineDocuments.js';

test('a cut upload waits for the signal, then lands', async () => {
  const target = new EventTarget();
  let tries = 0;
  let waiting = 0;
  const stored = uploadUntilStored(async () => {
    tries += 1;
    if (tries < 3) throw new TypeError('Failed to fetch');
  }, { isNetworkFailure, onWaiting: () => { waiting += 1; }, target });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(tries, 1);
  target.dispatchEvent(new Event('online'));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(tries, 2);
  target.dispatchEvent(new Event('online'));
  assert.equal(await stored, true);
  assert.equal(waiting, 1, 'said once');
});

test('a refused upload fails at once', async () => {
  let tries = 0;
  await assert.rejects(uploadUntilStored(async () => {
    tries += 1;
    throw Object.assign(new Error('The object exceeded the maximum allowed size'), { statusCode: 413 });
  }, { isNetworkFailure, target: new EventTarget() }), /maximum allowed size/);
  assert.equal(tries, 1);
});

test('an upload that lands the first time never waited', async () => {
  assert.equal(await uploadUntilStored(async () => {}, { isNetworkFailure, target: new EventTarget() }), false);
});

test('both upload paths keep trying while a tab has the file open', () => {
  const src = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(src, /storeUploadedBytes\(.*\{ keepTrying: openedBeforeStored, file, row: resolvedDoc,.*\}\)/);
  assert.match(src, /storeUploadedBytes\(.*\{ keepTrying: openAfterUpload, file, row: resolvedDoc,.*\}\)/);
});

test('the server’s own trouble is waited out, and the open document says so until its file lands (KAL-1018)', async () => {
  const target = new EventTarget();
  let tries = 0;
  let told = 0;
  const stop = subscribeFilesNotStored(() => { told += 1; });
  const stored = uploadUntilStored(async () => {
    tries += 1;
    if (tries < 2) throw Object.assign(new Error('Internal Server Error'), { status: 500 });
  }, { isNetworkFailure, documentId: 'doc-1', target });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(fileNotStored('doc-1'), 'server');
  assert.equal(anyFileOnlyInTab(), true);
  const view = getSyncStatusViewModel({ stage: 'idle', healthy: true, fileNotStored: fileNotStoredWords('server') }, 0, false, { offline: false });
  assert.equal(view.label, 'Not saved');
  assert.match(view.detail, /Keep Survey open: it uploads by itself/);
  target.dispatchEvent(new Event('online'));
  assert.equal(await stored, true);
  assert.equal(fileNotStored('doc-1'), null);
  assert.equal(anyFileOnlyInTab(), false);
  assert.equal(told, 2);
  stop();
});

test('a file the cloud refuses stays "Not saved" (KAL-1018)', async () => {
  await assert.rejects(uploadUntilStored(async () => {
    throw Object.assign(new Error('Payload too large'), { status: 413 });
  }, { isNetworkFailure, documentId: 'doc-2', target: new EventTarget() }));
  assert.equal(fileNotStored('doc-2'), 'failed');
  assert.match(fileNotStoredWords('failed'), /Export it now to keep a copy/);
});

test('bytes kept on this device while they wait: closing Survey loses nothing (KAL-1018)', async () => {
  const target = new EventTarget();
  let tries = 0;
  let kept = 0;
  let words = '';
  const stored = uploadUntilStored(async () => {
    tries += 1;
    if (tries < 3) throw new TypeError('Failed to fetch');
  }, { isNetworkFailure, documentId: 'doc-3', target, keep: async () => { kept += 1; return true; }, onWaiting: (text) => { words = text; } });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(fileNotStored('doc-3'), 'offline-kept');
  assert.equal(anyFileOnlyInTab(), true, 'doc-2 above is still only in its tab');
  assert.match(words, /only on this device for now/);
  target.dispatchEvent(new Event('online'));
  await new Promise((resolve) => setTimeout(resolve, 10));
  target.dispatchEvent(new Event('online'));
  await stored;
  assert.equal(kept, 1, 'kept once');
  assert.equal(fileNotStored('doc-3'), null);
  const src = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  // Landed: the queue for offline work lets go of it, so it is not sent twice.
  assert.match(src, /settleEntry\(user\.id, 'documents', row\.id, null, \(\) => null\);\s*pendingUploadFiles\(\)\.remove\(user\.id, row\.id\)/);
});
