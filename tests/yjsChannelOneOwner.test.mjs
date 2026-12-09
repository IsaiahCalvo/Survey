// The live document channel yjs:<documentId> has one owner. realtime-js gives
// every supabase.channel(topic) caller the same channel and joins it only on
// the first subscribe(), so PDFViewer's own KAL-309 listener used to take the
// join and leave YDocProvider's transport silent: a shared document's save
// dot stayed on "Syncing" for good (two-people-one-marker E2E, Dec 8).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as Y from 'yjs';
import { connect, onExcelSyncApplied } from '../src/lib/collab/SupabaseYjsProvider.js';

function fakeSupabase() {
  const handlers = new Map();
  let subscribeCb = null;
  const channel = {
    on(type, filter, cb) { handlers.set(`${type}:${filter?.event}`, cb); return channel; },
    subscribe(cb) { subscribeCb = cb; return channel; },
    send: async () => 'ok',
    unsubscribe() {},
  };
  return {
    supabase: { channel: () => channel, removeChannel() {} },
    fire: (event, payload) => handlers.get(`broadcast:${event}`)?.({ payload }),
    status: (s) => subscribeCb?.(s),
  };
}

test('the transport hands the Excel hint to listeners of its document only', () => {
  const fake = fakeSupabase();
  const states = [];
  const provider = connect('doc-a', new Y.Doc(), { supabase: fake.supabase, onTransportState: (s) => states.push(s) });
  const heardA = [];
  const heardB = [];
  const offA = onExcelSyncApplied('doc-a', (p) => heardA.push(p));
  const offB = onExcelSyncApplied('doc-b', (p) => heardB.push(p));
  fake.status('SUBSCRIBED');
  assert.deepEqual(states, ['online']);
  fake.fire('excel_sync_applied', { documentId: 'doc-a', excelRevision: 3 });
  assert.deepEqual(heardA, [{ documentId: 'doc-a', excelRevision: 3 }]);
  assert.deepEqual(heardB, []);
  offA();
  fake.fire('excel_sync_applied', { documentId: 'doc-a', excelRevision: 4 });
  assert.equal(heardA.length, 1, 'an unsubscribed listener hears nothing');
  provider.disconnect();
  offB();
});

test('a detached transport passes on no hint', () => {
  const fake = fakeSupabase();
  const provider = connect('doc-c', new Y.Doc(), { supabase: fake.supabase });
  const heard = [];
  const off = onExcelSyncApplied('doc-c', (p) => heard.push(p));
  provider.disconnect();
  fake.fire('excel_sync_applied', { documentId: 'doc-c' });
  assert.deepEqual(heard, []);
  off();
});

test('PDFViewer opens no yjs channel of its own while the live layer owns it', () => {
  const src = fs.readFileSync(path.resolve('src/PDFViewer.jsx'), 'utf8');
  const channelAt = src.indexOf('.channel(`yjs:${documentId}`)');
  assert.ok(channelAt > 0, 'fallback listener (live layer off) still there');
  const effectStart = src.lastIndexOf('useEffect(() => {', channelAt);
  const body = src.slice(effectStart, channelAt);
  assert.match(body, /if \(yjsDoc\) \{\s*const off = onExcelSyncApplied\(documentId, onHint\);\s*return \(\) => \{/);
  const effectEnd = src.indexOf('}, [', channelAt);
  assert.match(src.slice(effectEnd, effectEnd + 80), /yjsDoc\]\);/);
});
