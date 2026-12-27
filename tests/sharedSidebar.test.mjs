import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { commentSheetKeys } from '../src/utils/commentSheets.js';
import { OUTLINE_IN, SIDEBAR_SHARED_KEY, bringOver, deletedBookmarkIds, holdsOwnSidebar, outlineToAdd, readSharedSidebar, sidebarWrites } from '../src/utils/sharedSidebar.js';
import { withBookmarkOutline } from '../src/utils/pdfOutline.js';
import { readOutline } from '../src/tools/bookmarks.js';

const SHA = 'a'.repeat(64);
const pages = (...src) => src.map((n) => ({ src: n, rot: 0 }));
const keys = (...src) => commentSheetKeys(pages(...src), SHA);
const mark = (id, page, more = {}) => ({ id, name: id, type: 'bookmark', parentId: null, order: 0, pageIds: page ? [page] : [], ...more });
const names = (shared) => Object.fromEntries(shared.bookmarks.map((b) => [b.id, b.pageIds]));

test('a bookmark and a page name follow their sheet, go with a deleted page and come back with it', () => {
  const entries = sidebarWrites({ bookmarks: [mark('a', 1), mark('b', 3, { order: 1 })], pageNames: { 3: 'Roof' } }, {}, keys(1, 2, 3));
  assert.deepEqual(names(readSharedSidebar(entries, keys(3, 1, 2))), { a: [2], b: [1] });
  assert.deepEqual(readSharedSidebar(entries, keys(3, 1, 2)).pageNames, { 1: 'Roof' });
  const gone = readSharedSidebar(entries, keys(1, 2));
  assert.deepEqual(names(gone), { a: [1], b: [] });
  assert.deepEqual(gone.pageNames, {});
  // The window that deleted the page says so for one with other bytes open; a rename while it is gone keeps the sheet.
  const told = { ...entries, ...sidebarWrites(gone, entries, keys(1, 2)) };
  assert.deepEqual(names(readSharedSidebar(told, null)), { a: [1], b: [] });
  assert.deepEqual(names(readSharedSidebar(told, keys(1, 2, 3))), { a: [1], b: [3] });
  assert.deepEqual(sidebarWrites(gone, told, keys(1, 2)), {});
  const renamed = { ...entries, ...sidebarWrites({ ...gone, bookmarks: gone.bookmarks.map((b) => (b.id === 'b' ? { ...b, name: 'Beta' } : b)) }, entries, keys(1, 2)) };
  assert.deepEqual(names(readSharedSidebar(renamed, keys(1, 2, 3))), { a: [1], b: [3] });
});

test('two people adding at once both keep theirs; a delete and a cleared name stay gone', () => {
  const start = sidebarWrites({ bookmarks: [mark('a', 1)], pageNames: { 1: 'One' } }, {}, null);
  const seen = readSharedSidebar(start, null);
  const both = {
    ...start,
    ...sidebarWrites({ ...seen, bookmarks: [...seen.bookmarks, mark('mine', 2)] }, start, null),
    ...sidebarWrites({ ...seen, bookmarks: [...seen.bookmarks, mark('theirs', 3)] }, start, null),
  };
  assert.deepEqual(names(readSharedSidebar(both, null)), { a: [1], mine: [2], theirs: [3] });
  const now = readSharedSidebar(both, null);
  const less = { ...both, ...sidebarWrites({ bookmarks: now.bookmarks.filter((b) => b.id !== 'a'), pageNames: { 1: '' } }, both, null) };
  assert.deepEqual(names(readSharedSidebar(less, null)), { mine: [2], theirs: [3] });
  assert.deepEqual(readSharedSidebar(less, null).pageNames, {});
  assert.deepEqual([...deletedBookmarkIds(less)], ['a']);
});

test('what a browser held joins the shared list once, without doubles or deleted ones', () => {
  assert.equal(holdsOwnSidebar({ bookmarks: [mark('x', 1, { outlinePath: [0] })], pageNames: { 1: '' } }), false);
  const shared = { bookmarks: [mark('s', 1, { name: 'Roof' }), mark('g', 0, { name: 'Group', type: 'folder' })], pageNames: { 1: 'One' } };
  const held = {
    pageNames: { 1: 'Uno', 2: 'Two' },
    bookmarks: [mark('h1', 1, { name: 'Roof' }), mark('h2', 2), mark('h3', 3), mark('h4', 0, { name: 'Group', type: 'folder' }), mark('h5', 4, { parentId: 'h4' }), mark('pdf', 1, { outlinePath: [0] })],
  };
  const { pageNames, added } = bringOver(shared, held, new Set(['h3']));
  assert.deepEqual(pageNames, { 1: 'One', 2: 'Two' });
  assert.deepEqual(added.map((b) => [b.id, b.parentId]), [['h2', null], ['h5', 'g']]);
});

test('an exported PDF has the bookmarks as its outline, groups and all', async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 3; i += 1) doc.addPage([200, 200]);
  const old = await withBookmarkOutline(await doc.save(), [mark('old', 1, { name: 'Old secret' })]);
  const bytes = await withBookmarkOutline(old, [
    mark('b', 3, { name: 'Résumé 2', order: 2 }), mark('g', 0, { name: 'Group', type: 'folder', order: 1 }), mark('c', 2, { name: 'Inside', parentId: 'g' }),
  ]);
  const out = await PDFDocument.load(bytes);
  assert.ok(!JSON.stringify(out.context.enumerateIndirectObjects().map(([, o]) => String(o))).includes('Old secret'));
  const flat = JSON.stringify(readOutline(out));
  assert.ok(flat.indexOf('Group') < flat.indexOf('Inside') && flat.indexOf('Inside') < flat.indexOf('Résumé 2'), flat);
});

test('a list shared before the PDF outline was read takes the outline in once', () => {
  const start = sidebarWrites({ bookmarks: [mark('mine', 1)], pageNames: {} }, {}, null);
  assert.equal(start[SIDEBAR_SHARED_KEY], 1);
  const outline = [mark('pdf:A', 1, { outlinePath: ['A'] }), mark('pdf:B', 2, { outlinePath: ['B'] })];
  const shared = readSharedSidebar(start, null);
  const joined = { ...start, ...sidebarWrites({ ...shared, bookmarks: [...outlineToAdd(shared, { bookmarks: outline }), ...shared.bookmarks] }, start, null, true) };
  assert.equal(joined[SIDEBAR_SHARED_KEY], OUTLINE_IN);
  assert.equal(readSharedSidebar(joined, null).bookmarks.length, 3);
  assert.deepEqual(outlineToAdd(readSharedSidebar(joined, null), { bookmarks: outline }), []);
});
