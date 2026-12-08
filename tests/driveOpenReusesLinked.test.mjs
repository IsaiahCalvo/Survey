// Opening a OneDrive file that is already in Survey ("Open in Survey" in
// OneDrive, or Survey's own OneDrive picker) opens the linked document, never
// a copy. After a save back the file's bytes differ from the first upload, so
// the upload's same-bytes check missed it: each open made a new document, and
// on Free it hit the 5-document limit (seen live on Nightly, Dec 8).
// The browser may not read a link's drive and item ids (column grants), so
// the lookup is the server's driveLinkedDocument action; the live retest of
// the first, browser-side version got "permission denied" and found nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findLinkedDocument } from '../src/services/driveLinkedDocument.js';
import { DRIVE_ACTIONS, driveAction } from '../supabase/functions/_shared/driveFiles/service.js';

// A tiny stand-in for the Supabase query builder.
function table(rows, { fail = false } = {}) {
  const filters = [];
  let order = null;
  let limit = Infinity;
  const q = {
    select() { return q; },
    eq(col, val) { filters.push((r) => r[col] === val); return q; },
    is(col, val) { filters.push((r) => (r[col] ?? null) === val); return q; },
    in(col, vals) { filters.push((r) => vals.includes(r[col])); return q; },
    order(col, { ascending }) { order = { col, ascending }; return q; },
    limit(n) { limit = n; return q; },
    then(resolve) {
      if (fail) return resolve({ data: null, error: { message: 'boom' } });
      let out = rows.filter((r) => filters.every((f) => f(r)));
      if (order) out = [...out].sort((a, b) => (a[order.col] < b[order.col] ? -1 : 1) * (order.ascending ? 1 : -1));
      return resolve({ data: out.slice(0, limit), error: null });
    },
  };
  return q;
}

const DRIVE = 'b!drive';
const link = (document_id, item_id, updated_at, extra = {}) => ({ document_id, provider: 'msgraph', drive_id: DRIVE, item_id, updated_at, ...extra });
const doc = (id, extra = {}) => ({ id, name: `${id}.pdf`, file_path: `u/${id}.pdf`, archived: false, superseded_by: null, ...extra });

// `visible` is what the caller's own (RLS) reads of documents can see.
function serverCall({ links = [], visible = [], beta = true, failLinks = false } = {}) {
  return (body) => driveAction({
    user: { id: 'user-1' },
    body: { action: 'driveLinkedDocument', ...body },
    service: { from: (name) => (name === 'document_drive_links' ? table(links, { fail: failLinks }) : table([])) },
    userDb: {
      from: (name) => table(name === 'documents' ? visible : []),
      rpc: async (fn) => {
        if (fn === 'get_my_feature_flags') return { data: beta ? { 'drive-sync-back': true } : {} };
        if (fn === 'can_use_nightly') return { data: false };
        return { data: null, error: { message: 'no rpc' } };
      },
    },
    env: {},
    driveClientFor: async () => { throw new Error('no Microsoft call is needed'); },
  });
}

test('the action is allowed through the sheet-sync function', () => {
  assert.ok(DRIVE_ACTIONS.includes('driveLinkedDocument'));
});

test('a file already linked returns its document', async () => {
  const call = serverCall({ links: [link('d1', 'item-1', '2026-12-01')], visible: [doc('d1')] });
  const out = await call({ driveId: DRIVE, itemId: 'item-1' });
  assert.equal(out.document.id, 'd1');
  assert.equal(out.document.file_path, 'u/d1.pdf');
});

test('a file never linked, or another file, finds nothing (a normal open follows)', async () => {
  const call = serverCall({ links: [link('d1', 'item-1', '2026-12-01')], visible: [doc('d1')] });
  assert.equal((await call({ driveId: DRIVE, itemId: 'item-2' })).document, null);
  assert.equal((await call({ driveId: 'b!other', itemId: 'item-1' })).document, null);
});

test('archived or replaced documents are skipped; the newest live link wins', async () => {
  const call = serverCall({
    links: [link('old', 'item-1', '2026-11-01'), link('archived', 'item-1', '2026-12-05'), link('replaced', 'item-1', '2026-12-06'), link('live', 'item-1', '2026-12-03')],
    visible: [doc('old'), doc('archived', { archived: true }), doc('replaced', { superseded_by: 'live' }), doc('live')],
  });
  assert.equal((await call({ driveId: DRIVE, itemId: 'item-1' })).document.id, 'live');
});

test('a document the caller cannot see is never returned, even when linked', async () => {
  const call = serverCall({ links: [link('someone-elses', 'item-1', '2026-12-01')], visible: [] });
  assert.equal((await call({ driveId: DRIVE, itemId: 'item-1' })).document, null);
});

test('without the beta, or with no file named, the action refuses', async () => {
  await assert.rejects(serverCall({ beta: false })({ driveId: DRIVE, itemId: 'item-1' }));
  await assert.rejects(serverCall()({ driveId: DRIVE }));
});

test('the browser asks the server and falls back to a normal open on any failure', async () => {
  const asked = [];
  const call = async (action, body) => { asked.push([action, body]); return { document: doc('d1') }; };
  assert.equal((await findLinkedDocument({ driveId: DRIVE, itemId: 'item-1' }, { call })).id, 'd1');
  assert.deepEqual(asked, [['driveLinkedDocument', { driveId: DRIVE, itemId: 'item-1' }]]);
  assert.equal(await findLinkedDocument({ driveId: DRIVE, itemId: 'item-1' }, { call: async () => ({ error: 'Unknown drive action.' }) }), null, 'a server without the action yet');
  assert.equal(await findLinkedDocument({ driveId: DRIVE, itemId: 'item-1' }, { call: async () => { throw new Error('offline'); } }), null);
  assert.equal(await findLinkedDocument({ driveId: DRIVE, itemId: 'item-1' }, { call: async () => ({ document: doc('d1', { archived: true }) }) }), null);
  assert.equal(await findLinkedDocument({ driveId: DRIVE, itemId: 'item-1' }, {}), null);
  assert.equal(await findLinkedDocument({ itemId: 'item-1' }, { call }), null);
});

test('Home opens the linked document before downloading a copy, but not when adding to a project (source pin)', () => {
  const dashboard = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  const start = dashboard.indexOf('const openFromDrive = async (picked');
  const body = dashboard.slice(start, dashboard.indexOf('const got = await fetchDrivePdf(picked);', start));
  assert.match(body, /if \(!project\) \{/);
  assert.match(body, /const existing = await findLinkedDocument\(picked, \{ call: driveCall \}\);/);
  assert.match(body, /await handleDocumentClick\(existing\);/);
  assert.match(body, /return true;/);
});
