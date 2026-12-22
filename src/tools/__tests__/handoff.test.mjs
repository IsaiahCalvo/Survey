import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEXT_TOOL, putHandoff, takeHandoff } from '../handoff.js';

test('a passed file comes out once, whole, with its name', async () => {
  await putHandoff(new Uint8Array([37, 80, 68, 70]), 'plan.pdf', NEXT_TOOL);
  const file = await takeHandoff(NEXT_TOOL);
  assert.equal(file.name, 'plan.pdf');
  assert.equal(file.type, 'application/pdf');
  assert.deepEqual([...new Uint8Array(await file.arrayBuffer())], [37, 80, 68, 70]);
  assert.equal(await takeHandoff(NEXT_TOOL), null);
});

// Safari refuses a Blob in a private tab's IndexedDB ("Error preparing
// Blob/File data to be stored"), so "Open in Survey" and "Continue with" failed.
test('the file is stored as bytes, never a Blob', async () => {
  await putHandoff(new File([new Uint8Array([1, 2])], 'a.pdf'), 'a.pdf');
  const row = await new Promise((resolve, reject) => {
    const open = indexedDB.open('survey-tools-handoff', 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const get = open.result.transaction('files').objectStore('files').get('latest');
      get.onsuccess = () => { open.result.close(); resolve(get.result); };
    };
  });
  assert.ok(row.data instanceof ArrayBuffer);
  assert.equal(Object.values(row).some((value) => value instanceof Blob), false);
});
