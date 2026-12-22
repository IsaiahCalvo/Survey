// #2425: an open document's upload that was cut off is tried again by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { uploadUntilStored } from '../src/services/uploadUntilStored.js';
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
  assert.match(src, /storeUploadedBytes\(.*\{ keepTrying: openedBeforeStored \}\)/);
  assert.match(src, /storeUploadedBytes\(.*\{ keepTrying: openAfterUpload \}\)/);
});
