import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createDocumentLockStateSequence,
  fetchDocumentLockState,
  subscribeDocumentLockState,
} from '../src/services/documentLockService.js';
import {
  __resetDocumentMetadataCacheForTests,
  resolveDocumentMetadata,
} from '../src/services/documentMetadataResolver.js';
import { afterReads, fakeNotesClient } from './helpers/rowNote.mjs';

function rowClient(row) {
  return {
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => ({ data: row, error: null }),
              };
            },
          };
        },
      };
    },
  };
}

test('initial lock read bypasses a stale unlocked metadata cache', async () => {
  __resetDocumentMetadataCacheForTests();
  await resolveDocumentMetadata('doc-1', {
    supabase: rowClient({
      id: 'doc-1',
      locked_at: null,
      locked_by: null,
      locked_label: null,
    }),
  });

  const fresh = await fetchDocumentLockState('doc-1', rowClient({
    id: 'doc-1',
    locked_at: '2026-07-23T12:00:00.000Z',
    locked_by: 'owner-1',
    locked_label: 'IFC',
  }));
  assert.deepEqual(fresh, {
    lockedAt: '2026-07-23T12:00:00.000Z',
    lockedBy: 'owner-1',
    lockedLabel: 'IFC',
  });
});

test('newer Realtime lock state wins over an older delayed initial fetch', async () => {
  const applied = [];
  const sequence = createDocumentLockStateSequence((state) => applied.push(state));
  const initialGeneration = sequence.snapshot();

  sequence.applyRealtime({ lockedAt: 'new-lock', lockedBy: 'owner', lockedLabel: null });
  const didApplyStaleFetch = sequence.applyInitial(initialGeneration, {
    lockedAt: null,
    lockedBy: null,
    lockedLabel: null,
  });

  assert.equal(didApplyStaleFetch, false);
  assert.deepEqual(applied, [
    { lockedAt: 'new-lock', lockedBy: 'owner', lockedLabel: null },
  ]);
});

test('document lock Realtime subscription maps remote UPDATE and tears down', async () => {
  const row = { id: 'doc-1', locked_at: '2026-07-23T12:00:00.000Z', locked_by: 'owner-1', locked_label: 'IFC' };
  const client = fakeNotesClient({ tables: { documents: [row, { id: 'other-doc', locked_at: 'ignored' }] } });
  const states = [];
  const unsubscribe = subscribeDocumentLockState('doc-1', (state) => {
    states.push(state);
  }, client);

  const [channel] = client.channels;
  assert.equal(channel.topic, 'rows:document:doc-1');
  assert.equal(channel.options.config.private, true, 'the database checks who may hear it');
  channel.note('documents', 'UPDATE', { id: 'doc-1' });
  channel.note('documents', 'UPDATE', { id: 'other-doc' });
  await afterReads();
  Object.assign(row, {
    locked_at: null, locked_by: null, locked_label: null, user_archived_at: '2026-11-10T05:40:00.000Z',
  });
  channel.note('documents', 'UPDATE', { id: 'doc-1' });
  await afterReads();

  assert.deepEqual(states, [
    {
      lockedAt: '2026-07-23T12:00:00.000Z',
      lockedBy: 'owner-1',
      lockedLabel: 'IFC',
      archivedAt: null,
    },
    // The owner's row also carries Archive (the viewer's live Archive note).
    { lockedAt: null, lockedBy: null, lockedLabel: null, archivedAt: '2026-11-10T05:40:00.000Z' },
  ]);
  unsubscribe();
  await afterReads(5);
  assert.deepEqual(client.removed, [channel]);
});

test('a file on this device only never asks the server for lock updates', () => {
  let asked = 0;
  const client = { channel() { asked += 1; throw new Error('must not subscribe'); } };
  const unsubscribe = subscribeDocumentLockState('device-d0585aec-7209-46a8-b628-33caea936dfb', () => {}, client);
  assert.equal(asked, 0);
  unsubscribe();
});
