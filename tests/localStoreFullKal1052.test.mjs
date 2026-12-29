/* A file with no server behind it (a visitor's, or an offline copy) on a
   device with no room: the marks are not on the device, Survey knows it, and
   writes them once there is room (KAL-1052). */
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import * as Y from 'yjs';
import { openAnnotationDoc } from '../src/services/annotationDocSync.js';

const rect = (id) => ({ type: 'rect', left: 1, top: 1, width: 9, height: 9, id, data: { id } });
const open = () => openAnnotationDoc({
  actorUserId: 'device-local', documentId: 'device-full', supabase: null, clientId: 'c',
  enableRealtime: false, doc: new Y.Doc(), repairRetryDelayMs: 10,
});
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('marks a full device refused are counted, then kept once there is room', async () => {
  const { add } = IDBObjectStore.prototype;
  let full = false;
  IDBObjectStore.prototype.add = function guarded(...args) {
    const request = add.apply(this, args);
    if (!full || this.name !== 'updates') return request;
    this.transaction.abort();
    return {}; // y-indexeddb never handles the refusal of its own request
  };
  try {
    const first = await open();
    first.applyByPage({ 1: { objects: [rect('a')] } });
    await pause(50);
    assert.equal(first.getSyncStatus().notOnDevice, 0);
    full = true;
    first.applyByPage({ 1: { objects: [rect('a'), rect('b')] } });
    await pause(200);
    assert.ok(first.getSyncStatus().notOnDevice > 0);
    full = false;
    for (let i = 0; i < 100 && first.getSyncStatus().notOnDevice; i += 1) await pause(20);
    assert.equal(first.getSyncStatus().notOnDevice, 0);
    await first.destroy();

    const again = await open();
    assert.deepEqual(Object.values(again.getByPage?.() ?? {})[0]?.objects.map((mark) => mark.id).sort(), ['a', 'b']);
    await again.destroy();
  } finally {
    IDBObjectStore.prototype.add = add;
  }
});
