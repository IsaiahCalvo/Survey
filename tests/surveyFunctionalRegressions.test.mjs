import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import * as Y from 'yjs';
import { getMetaValue, setMetaValue } from '../supabase/functions/_shared/services/annotationDocStore.js';
import { materializeAcceptedOps, readFrontier, readReviewSet } from '../src/services/excelSyncClient.js';
import {
  createOfflineDocuments, forgetUnverifiedCopy, openedFromUnverifiedCopy, readPdfWithOfflineCopy, unverifiedCopySha,
} from '../src/services/offlineDocuments.js';

test('#2033: every skipped deleted marker survives reopening the Yjs document', async () => {
  const doc = new Y.Doc();
  const reopened = new Y.Doc();
  try {
    const templateId = 'doors';
    const ops = [1, 2].map((revision) => ({
      opUuid: `edit-${revision}`, excelRevision: revision, opStatus: 'accepted', opType: 'apply',
      markerAnnotationId: `door-${revision}`,
      patch_payload: { changedFieldKeys: ['notes'], fields: { notes: 'Edited in Excel' } },
    }));
    await materializeAcceptedOps({
      templateId, ops,
      getMeta: (key) => getMetaValue(doc, key),
      setMeta: (key, value, origin) => setMetaValue(doc, key, value, origin),
      getMarkers: () => ({}),
      writeMarker: () => assert.fail('Deleted markers should never be written'),
    });

    Y.applyUpdate(reopened, Y.encodeStateAsUpdate(doc));
    const getMeta = (key) => getMetaValue(reopened, key);
    assert.equal(readFrontier({ templateId, getMeta }), 2);
    assert.deepEqual(readReviewSet({ templateId, getMeta }), {
      'edit-1': { revision: 1, markerAnnotationId: 'door-1', status: 'skipped_deleted' },
      'edit-2': { revision: 2, markerAnnotationId: 'door-2', status: 'skipped_deleted' },
    });
  } finally {
    doc.destroy();
    reopened.destroy();
  }
});

test('#2023: a kept PDF remains unverified until a usable lookup vouches for it', async (t) => {
  const row = { id: 'kept-2023', name: 'Kept.pdf', file_path: 'actor/kept.pdf', page_count: 1 };
  const bytes = new TextEncoder().encode('%PDF-1.6 fixture');
  const sha = createHash('sha256').update(bytes).digest('hex');
  const store = createOfflineDocuments({ indexedDb: new IDBFactory() });
  t.after(() => forgetUnverifiedCopy(row.id));
  await store.pin({ actorId: 'actor', row, bytes });
  const open = (currentSha, onOfflineCopy) => readPdfWithOfflineCopy({
    store, actorId: 'actor', path: row.file_path,
    navigatorRef: { onLine: true },
    read: async () => { throw new TypeError('Failed to fetch'); },
    currentSha, onOfflineCopy,
  });

  for (const lookup of [
    async () => null,
    async () => { throw new Error('Database down'); },
    async () => 'unusable hash',
  ]) {
    let detail;
    const pdf = await open(lookup, (info) => { detail = info; });
    assert.deepEqual(new Uint8Array(await pdf.arrayBuffer()), bytes);
    assert.equal(detail.unverified, true);
    assert.equal(openedFromUnverifiedCopy(row.id), true);
    assert.equal(unverifiedCopySha(row.id), sha);
  }

  await open(async () => sha.toUpperCase());
  assert.equal(openedFromUnverifiedCopy(row.id), false);
  await assert.rejects(open(async () => '0'.repeat(64)), /Failed to fetch/);
});
