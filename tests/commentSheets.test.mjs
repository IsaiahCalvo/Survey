import test from 'node:test';
import assert from 'node:assert/strict';
import { commentPageMoves, commentSheetChanges, commentSheetKeys, noteCommentSheets, placeComments } from '../src/utils/commentSheets.js';
import { transformPageState } from '../src/utils/pageAnnotationReindex.js';

const SHA = 'a'.repeat(64);
const page = (src, extra = {}) => ({ src, rot: 0, blank: null, ...extra });
const row = (id, pageNumber, extra = {}) => ({ id, pageNumber, savedPage: pageNumber, threadId: null, sheetKey: null, sheetGone: false, ...extra });
const where = (list) => Object.fromEntries(list.map((c) => [c.id, c.pageNumber]));

test('a comment follows its sheet when a page is added, moved and deleted, and comes back', () => {
  const keys = commentSheetKeys([page(1), page(2), page(3)], SHA);
  const rows = [row('a', 2, { sheetKey: keys[1] }), row('reply', 2, { threadId: 'a' }), row('b', 3, { sheetKey: keys[2] })];
  const blank = { src: null, rot: 0, blank: { width: 10, height: 10 }, sheetId: 'new' };
  const added = commentSheetKeys([page(1), blank, page(2), page(3)], SHA);
  assert.deepEqual(where(placeComments(rows, added)), { a: 3, reply: 3, b: 4 });
  const deleted = commentSheetKeys([page(3), page(1)], SHA);
  assert.deepEqual(where(placeComments(rows, deleted)), { b: 1 });
  assert.deepEqual(where(placeComments(rows, keys)), { a: 2, reply: 2, b: 3 });
});

test('a copy of a page is another sheet', () => {
  const keys = commentSheetKeys([page(1), page(1, { sheetId: 'copy' }), page(2)], SHA);
  assert.equal(new Set(keys).size, 3);
  assert.deepEqual(where(placeComments([row('a', 1, { sheetKey: commentSheetKeys([page(1)], SHA)[0] })], keys)), { a: 1 });
});

test('an old row is read by its page number, and keeps the sheet it was first seen on', () => {
  const seen = new Map();
  const rows = [row('old', 2)];
  assert.deepEqual(where(placeComments(rows, null, seen)), { old: 2 });
  const keys = commentSheetKeys([page(1), page(2)], SHA);
  noteCommentSheets(rows, keys, seen);
  const swapped = commentSheetKeys([page(2), page(1)], SHA);
  assert.deepEqual(where(placeComments(rows, swapped, seen)), { old: 1 });
  assert.deepEqual(commentSheetChanges(rows, swapped, seen), { keys: { old: keys[1] }, moved: true });
});

test('nothing is saved when the rows already say it; a gone sheet is said once', () => {
  const keys = commentSheetKeys([page(1), page(2)], SHA);
  assert.deepEqual(commentSheetChanges([row('a', 2, { sheetKey: keys[1] })], keys, new Map()), { keys: {}, moved: false });
  const one = keys.slice(0, 1);
  assert.equal(commentSheetChanges([row('a', 2, { sheetKey: keys[1] })], one, new Map()).moved, true);
  assert.equal(commentSheetChanges([row('a', 2, { sheetKey: keys[1], sheetGone: true })], one, new Map()).moved, false);
});

test('a key made over another PDF is not used', () => {
  const other = commentSheetKeys([page(1), page(2)], 'b'.repeat(64));
  const keys = commentSheetKeys([page(2), page(1)], SHA);
  assert.deepEqual(where(placeComments([row('a', 2, { sheetKey: other[0] })], keys)), { a: 2 });
});

test('without a page list the comments move by number, and an undone delete brings them back', () => {
  const model = { pageComments: { a: { pageNumber: 2 }, b: { pageNumber: 3 } } };
  const deleted = transformPageState(model, { type: 'delete', page: 2 });
  assert.deepEqual(deleted.pageComments, { b: { pageNumber: 2 } });
  const moves = commentPageMoves(model.pageComments, deleted.pageComments);
  assert.deepEqual(moves, { a: 0, b: 2 });
  const rows = [row('a', 2), row('b', 3)];
  const pending = { a: { from: 2, page: 0 }, b: { from: 3, page: 2 } };
  assert.deepEqual(where(placeComments(rows, null, null, pending)), { b: 2 });
  // The database row caught up: the pending move is over.
  assert.deepEqual(where(placeComments([row('b', 2)], null, null, pending)), { b: 2 });
  const back = transformPageState(deleted, { type: 'restore', afterPage: 1, fromPage: 2, from: model });
  assert.deepEqual(back.pageComments, model.pageComments);
});
