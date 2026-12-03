// #1996 (Codex code hunt, 2026-12-02): an old refused save (42501, a drawing
// lock) left its evidence in the outbox's quarantine store for good. Every
// later online open read that evidence, skipped recovery of the whole local
// copy and painted the server view over it, so a mark drawn offline after the
// unlock vanished and never reached the server.
//
// The refusal rotates the local copy to a clean generation (accepted state
// only). Evidence from an older generation than the copy now in use no longer
// describes that copy, so the copy is recovered as usual and its edits go
// through the normal permission check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';

import { openAnnotationDoc } from '../src/services/annotationDocSync.js';
import { createAnnotationOutbox, createMemoryAnnotationOutbox } from '../src/services/annotationDocOutbox.js';

const rect = (id) => ({
  type: 'rect',
  left: 10,
  top: 20,
  width: 100,
  height: 50,
  stroke: '#ff0000',
  strokeWidth: 2,
  fill: 'transparent',
  data: { id, type: 'rect' },
});

// The WAL + snapshot row (same shape as annotationOpenSpeed.test.mjs).
function createCloud(documentId) {
  const rows = [];
  let snapshot = null;
  const control = { failAppends: false, denyAppends: false };
  const readBuilder = () => {
    let gtSeq = null;
    let selected = '';
    const filters = new Map();
    const builder = {
      select(columns) { selected = columns; return builder; },
      eq(column, value) { filters.set(column, value); return builder; },
      gt(_column, value) { gtSeq = Number(value); return builder; },
      order() { return builder; },
      limit() { return builder; },
      then(resolve, reject) {
        let data = rows.filter((row) => (
          [...filters].every(([column, value]) => row[column] === value)
          && (gtSeq == null || row.seq > gtSeq)
        ));
        if (selected === 'client_seq') data = data.map((row) => ({ client_seq: row.client_seq }));
        return Promise.resolve({ data, error: null }).then(resolve, reject);
      },
    };
    return builder;
  };
  const makeClient = (actor) => ({
    actor,
    supabase: {
      async rpc(name, args) {
        if (name === 'append_annotation_update') {
          if (control.failAppends) return { data: null, error: { message: 'Failed to fetch' } };
          if (control.denyAppends) return { data: null, error: { code: '42501', message: 'drawing is locked' } };
          const existing = rows.find((row) => row.client_id === args.p_client_id && row.client_seq === args.p_client_seq);
          if (existing) return { data: [{ seq: existing.seq }], error: null };
          const row = {
            document_id: documentId,
            client_id: args.p_client_id,
            client_seq: args.p_client_seq,
            actor_user_id: actor,
            data: args.p_data,
            seq: rows.length + 1,
          };
          rows.push(row);
          return { data: [{ seq: row.seq }], error: null };
        }
        if (name === 'store_annotation_snapshot') {
          if (control.failAppends) return { data: null, error: { message: 'Failed to fetch' } };
          snapshot = {
            snapshot: args.p_snapshot,
            at_seq: args.p_at_seq,
            encoding_version: args.p_encoding_version,
            writer_id: args.p_writer_id,
            writer_epoch: args.p_writer_epoch,
          };
          return { data: true, error: null };
        }
        throw new Error(`unexpected rpc ${name}`);
      },
      from(table) {
        if (table === 'annotation_updates') return readBuilder();
        if (table === 'annotation_snapshots') {
          return {
            select(columns) {
              const wantsBody = /(^|[,\s])snapshot([,\s]|$)/.test(columns);
              const b = {
                eq() { return b; },
                async maybeSingle() {
                  if (!snapshot) return { data: null, error: null };
                  if (wantsBody) return { data: { ...snapshot }, error: null };
                  const { snapshot: _body, ...identity } = snapshot;
                  return { data: identity, error: null };
                },
              };
              return b;
            },
          };
        }
        throw new Error(`unexpected table ${table}`);
      },
    },
  });
  return { rows, control, makeClient, get snapshot() { return snapshot; } };
}


function withFakeIndexedDb() {
  const previous = { indexedDB: globalThis.indexedDB, IDBKeyRange: globalThis.IDBKeyRange };
  globalThis.indexedDB = new IDBFactory();
  globalThis.IDBKeyRange = IDBKeyRange;
  return () => {
    globalThis.indexedDB = previous.indexedDB;
    globalThis.IDBKeyRange = previous.IDBKeyRange;
  };
}


function withLocalStorage() {
  const previous = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: (key) => { values.delete(key); },
  };
  return () => { globalThis.localStorage = previous; };
}

// y-indexeddb stores an update a moment after the edit.
const stored = () => new Promise((resolve) => setTimeout(resolve, 300));

const ids = (byPage) => Object.values(byPage || {})
  .flatMap((page) => (page?.objects || []).map((object) => object?.data?.id))
  .sort();

function open(supabase, { documentId, outboxStore, clientId, actor }) {
  return openAnnotationDoc({
    documentId,
    supabase,
    clientId,
    actorUserId: actor,
    enableLocal: true,
    enableRealtime: false,
    doc: new Y.Doc(),
    outboxStore,
    snapshotRetryDelayMs: 0,
    repairRetryDelayMs: 60_000,
  });
}

for (const kind of ['memory', 'indexeddb']) test(`#1996 (${kind} outbox): a mark drawn offline after an unlock syncs, though an older save was refused`, async () => {
  const restoreIdb = withFakeIndexedDb();
  const restoreStorage = withLocalStorage();
  try {
    const documentId = 'doc-1996';
    const cloud = createCloud(documentId);
    const me = cloud.makeClient('field-user');
    // 'indexeddb': each online open makes its own IndexedDB outbox, as the app does.
    const outboxStore = kind === 'memory' ? createMemoryAnnotationOutbox() : null;
    const evidence = async () => {
      const outbox = outboxStore || await createAnnotationOutbox();
      try {
        return await outbox.listQuarantined(documentId, me.actor);
      } finally {
        if (!outboxStore) await outbox.close?.();
      }
    };

    // 1. Online, the drawing is locked: the mark is refused and quarantined.
    cloud.control.denyAppends = true;
    const locked = await open(me.supabase, { documentId, outboxStore, clientId: 'c1', actor: me.actor });
    locked.applyByPage({ 1: { objects: [rect('refused')] } });
    await locked.drain();
    await stored();
    assert.deepEqual(ids(locked.getByPage()), [], 'the refused mark is rolled back');
    assert.equal(cloud.rows.length, 0, 'the refused mark never reaches the server');
    await locked.destroy();
    assert.ok((await evidence()).length > 0, 'the refusal is kept as evidence');

    // 2. The drawing is unlocked. Offline (no server, so no outbox, as in the
    // app's offline open), draw a new mark.
    cloud.control.denyAppends = false;
    const offline = await open(null, { documentId, outboxStore: null, clientId: 'c2', actor: me.actor });
    offline.applyByPage({ 1: { objects: [rect('after-unlock')] } });
    await offline.drain();
    await stored();
    await offline.destroy();

    // The mark survives an offline reopen.
    const offlineAgain = await open(null, { documentId, outboxStore: null, clientId: 'c3', actor: me.actor });
    assert.deepEqual(ids(offlineAgain.getByPage()), ['after-unlock'], 'the offline mark is kept on the device');
    await offlineAgain.destroy();

    // 3. Back online: the new mark stays and reaches the server.
    const online = await open(me.supabase, { documentId, outboxStore, clientId: 'c4', actor: me.actor });
    await online.drain();
    assert.deepEqual(ids(online.getByPage()), ['after-unlock'], 'the mark made after the unlock stays');
    assert.equal(cloud.rows.length, 1, 'the mark made after the unlock reaches the server');
    assert.ok(
      (await evidence()).length > 0,
      'the refused save stays as evidence; only its hold on the clean copy ends',
    );
    await online.destroy();
  } finally {
    restoreStorage();
    restoreIdb();
  }
});
