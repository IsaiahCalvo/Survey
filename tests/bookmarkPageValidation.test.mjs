import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBookmarkPage, prepareAtomicBookmarkEdit } from '../src/sidebar/bookmarkEditUtils.js';

test('bookmark destinations use whole in-range page numbers, never a prefix or a clamped page', () => {
  for (const value of ['2.5', '2e1', '3–4', '3 text', '0', '9', '-2', '', null, '9999999999999999999']) {
    assert.equal(parseBookmarkPage(value, 8), null, String(value));
    assert.equal(prepareAtomicBookmarkEdit({
      bookmarks: [], bookmark: { type: 'bookmark' }, name: 'West', page: value, numPages: 8,
    }).ok, false, String(value));
  }
  assert.equal(parseBookmarkPage(' 008 ', 8), 8);
  assert.equal(parseBookmarkPage(1, 8), 1);
  assert.equal(parseBookmarkPage('300'), 300);
});
