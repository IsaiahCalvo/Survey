import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import * as Y from 'yjs';
import { openAnnotationDoc, __test } from '../src/services/annotationDocSync.js';

test('rejoin retries a missed mark after the read API recovers on a healthy socket', async () => {
  const doc = new Y.Doc();
  const author = new Y.Doc();
  const log = [];
  let onStatus;
  let socketJoined = false;
  let tailReadsAfterRecovery = 0;
  let failedOnce = false;
  let signedIn;
  const client = {
    auth: { onAuthStateChange(cb) { signedIn = cb; } },
    from(table) {
      if (table === 'annotation_snapshots') {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) };
      }
      assert.equal(table, 'annotation_updates');
      let cursor;
      const query = {
        select: () => query, eq: () => query, order: () => query, limit: () => query,
        gt: (_key, seq) => { cursor = Number(seq); return query; },
        then(resolve) {
          if (cursor == null) return resolve({ data: [] });
          if (socketJoined && !failedOnce) {
            failedOnce = true;
            return resolve({ error: { code: 'XX000', message: 'temporary read failure' } });
          }
          if (socketJoined) tailReadsAfterRecovery += 1;
          return resolve({ data: log.filter(({ seq }) => seq > cursor) });
        },
      };
      return query;
    },
    channel: () => ({
      on() { return this; },
      subscribe(callback) { onStatus = callback; return this; },
    }),
    removeChannel: async () => {},
  };
  let handle;
  try {
    handle = await openAnnotationDoc({
      documentId: 'shared-plan', actorUserId: 'editor', clientId: 'reader',
      doc, supabase: client, enableLocal: false, enableRealtime: true,
    });
    await onStatus('SUBSCRIBED');
    onStatus('CLOSED');
    author.getMap('marks').set('remote-mark', { id: 'remote-mark', pageNumber: 1, type: 'rect' });
    log.push({ seq: 1, client_id: 'writer', data: __test.bytesToPgHex(Y.encodeStateAsUpdate(author)) });

    socketJoined = true;
    // A channel the server shut stays shut: the next join is a new channel, asked
    // for at once when somebody signs in again (rowNotes.js).
    signedIn('SIGNED_IN', { access_token: 'token' });
    await delay(5);
    // The mark predates this join, so it can only arrive through a catch-up read.
    await onStatus('SUBSCRIBED');
    assert.equal(failedOnce, true);
    await delay(1_100);
    const automatic = {
      retried: tailReadsAfterRecovery > 0,
      hasMark: doc.getMap('marks').has('remote-mark'),
      stage: handle.getSyncStatus().stage,
    };
    // A second join is a positive control: the log and row are readable.
    await onStatus('SUBSCRIBED');
    assert.equal(doc.getMap('marks').has('remote-mark'), true);
    assert.equal(handle.getSyncStatus().stage, 'idle');
    assert.deepEqual(automatic, { retried: true, hasMark: true, stage: 'idle' });
  } finally {
    await handle?.destroy();
    author.destroy();
    doc.destroy();
  }
});
