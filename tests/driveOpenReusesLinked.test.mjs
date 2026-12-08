// Opening a OneDrive file that is already in Survey ("Open in Survey" in
// OneDrive, or Survey's own OneDrive picker) opens the linked document, never
// a copy. After a save back the file's bytes differ from the first upload, so
// the upload's same-bytes check missed it: each open made a new document, and
// on Free it hit the 5-document limit (seen live on Nightly, Dec 8).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findLinkedDocument } from '../src/services/driveLinkedDocument.js';

// A tiny stand-in for the Supabase query builder over two tables.
function fakeClient(tables, { fail = null } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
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
          calls.push(table);
          if (fail === table) return resolve({ data: null, error: { message: 'boom' } });
          let rows = (tables[table] || []).filter((r) => filters.every((f) => f(r)));
          if (order) rows = [...rows].sort((a, b) => (a[order.col] < b[order.col] ? -1 : 1) * (order.ascending ? 1 : -1));
          return resolve({ data: rows.slice(0, limit), error: null });
        },
      };
      return q;
    },
  };
}

const link = (document_id, item_id, updated_at, extra = {}) => ({ document_id, provider: 'msgraph', drive_id: 'b!drive', item_id, updated_at, ...extra });
const doc = (id, extra = {}) => ({ id, name: `${id}.pdf`, file_path: `u/${id}.pdf`, archived: false, superseded_by: null, ...extra });

test('a file already linked opens its document', async () => {
  const client = fakeClient({ document_drive_links: [link('d1', 'item-1', '2026-12-01')], documents: [doc('d1')] });
  const found = await findLinkedDocument({ driveId: 'b!drive', itemId: 'item-1' }, { client });
  assert.equal(found.id, 'd1');
  assert.equal(found.file_path, 'u/d1.pdf');
});

test('a file never linked, or another file, finds nothing (a normal open follows)', async () => {
  const client = fakeClient({ document_drive_links: [link('d1', 'item-1', '2026-12-01')], documents: [doc('d1')] });
  assert.equal(await findLinkedDocument({ driveId: 'b!drive', itemId: 'item-2' }, { client }), null);
  assert.equal(await findLinkedDocument({ driveId: 'b!other', itemId: 'item-1' }, { client }), null);
  assert.equal(await findLinkedDocument({ driveId: 'b!drive', itemId: 'item-1', provider: 'google' }, { client }), null);
});

test('archived or replaced documents are skipped; the newest live link wins', async () => {
  const client = fakeClient({
    document_drive_links: [
      link('old', 'item-1', '2026-11-01'),
      link('archived', 'item-1', '2026-12-05'),
      link('replaced', 'item-1', '2026-12-06'),
      link('live', 'item-1', '2026-12-03'),
    ],
    documents: [doc('old'), doc('archived', { archived: true }), doc('replaced', { superseded_by: 'live' }), doc('live')],
  });
  assert.equal((await findLinkedDocument({ driveId: 'b!drive', itemId: 'item-1' }, { client })).id, 'live');
});

test('a link whose document is gone or unreadable finds nothing', async () => {
  const client = fakeClient({ document_drive_links: [link('gone', 'item-1', '2026-12-01')], documents: [] });
  assert.equal(await findLinkedDocument({ driveId: 'b!drive', itemId: 'item-1' }, { client }), null);
});

test('any failure falls back to a normal open, never throws', async () => {
  const tables = { document_drive_links: [link('d1', 'item-1', '2026-12-01')], documents: [doc('d1')] };
  assert.equal(await findLinkedDocument({ driveId: 'b!drive', itemId: 'item-1' }, { client: fakeClient(tables, { fail: 'document_drive_links' }) }), null);
  assert.equal(await findLinkedDocument({ driveId: 'b!drive', itemId: 'item-1' }, { client: fakeClient(tables, { fail: 'documents' }) }), null);
  assert.equal(await findLinkedDocument({ driveId: 'b!drive', itemId: 'item-1' }, { client: { from() { throw new Error('offline'); } } }), null);
  assert.equal(await findLinkedDocument({ driveId: 'b!drive', itemId: 'item-1' }, {}), null);
  assert.equal(await findLinkedDocument({ itemId: 'item-1' }, { client: fakeClient(tables) }), null);
});

test('Home opens the linked document before downloading a copy, but not when adding to a project (source pin)', () => {
  const dashboard = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  const start = dashboard.indexOf('const openFromDrive = async (picked');
  const body = dashboard.slice(start, dashboard.indexOf('const got = await fetchDrivePdf(picked);', start));
  assert.match(body, /if \(!project\) \{/);
  assert.match(body, /const existing = await findLinkedDocument\(picked, \{ client: supabase \}\);/);
  assert.match(body, /await handleDocumentClick\(existing\);/);
  assert.match(body, /return true;/);
});
