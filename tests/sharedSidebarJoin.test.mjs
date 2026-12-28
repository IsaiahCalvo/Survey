import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { joinShared, readSharedSidebar, sidebarWrites } from '../src/utils/sharedSidebar.js';

const mark = (id, page, more = {}) => ({ id, name: id, type: 'bookmark', parentId: null, order: 0, pageIds: [page], ...more });
const ids = (state) => state.bookmarks.map((b) => b.id).sort();
const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');

// What is shared now: `old` since this browser last looked, `theirs` new, and
// a page a teammate renamed.
const entries = sidebarWrites({ bookmarks: [mark('old', 1), mark('theirs', 2)], pageNames: { 1: 'Lobby' } }, {}, null);
const shared = readSharedSidebar(entries, null);
const after = (state) => readSharedSidebar({ ...entries, ...sidebarWrites(state, entries, null) }, null);

test('an edit made while the document loads never deletes what others added', () => {
  const held = { bookmarks: [mark('old', 1), mark('mine', 3)], pageNames: { 1: 'Ground' } };
  const { state, write } = joinShared(shared, held, entries, { meet: true, touched: true, canWrite: true });
  assert.equal(write, true);
  assert.deepEqual(ids(after(state)), ['mine', 'old', 'theirs']);
  assert.deepEqual(after(state).pageNames, { 1: 'Lobby' });
});

test('once the list is in, a delete is a delete, and reading back writes nothing', () => {
  const less = { bookmarks: shared.bookmarks.filter((b) => b.id !== 'old'), pageNames: shared.pageNames };
  const edit = joinShared(shared, less, entries, { touched: true, canWrite: true });
  assert.equal(edit.write, true);
  assert.deepEqual(ids(after(edit.state)), ['theirs']);
  assert.equal(joinShared(shared, shared, entries, { canWrite: true }).write, false);
  assert.equal(joinShared(shared, less, entries, { touched: true }).write, false);
});

test('bookmarks kept while the document was locked join the list when it opens up', () => {
  const held = { bookmarks: [mark('old', 1), mark('mine', 3, { onlyHere: true })], pageNames: {} };
  for (const touched of [false, true]) {
    const { state, write } = joinShared(shared, held, entries, { touched, canWrite: true });
    assert.equal(write, true);
    assert.ok(state.bookmarks.every((b) => !b.onlyHere));
    assert.ok(ids(after(state)).includes('mine'));
  }
  // Nobody pressed anything: a teammate's bookmark not drawn here yet stays.
  assert.deepEqual(ids(after(joinShared(shared, held, entries, { canWrite: true }).state)), ['mine', 'old', 'theirs']);
  // Still only looking: they stay in this browser.
  const looking = joinShared(shared, held, entries, { meet: true });
  assert.equal(looking.write, false);
  assert.equal(looking.state.bookmarks.find((b) => b.id === 'mine').onlyHere, true);
});

test('comments wait for the saved page list before they are tied to a sheet', () => {
  const read = viewer.indexOf('apply(excelSyncMetaGet(PAGE_RECORDS_META_KEY), true);');
  assert.ok(read > 0 && viewer.slice(read, read + 120).includes('setPageListReadFor(pageViewBaseDoc);'));
  assert.match(viewer, /settled: pagesSettled && pageListReadFor === getPageViewBase\(pdfDoc\)/);
});
