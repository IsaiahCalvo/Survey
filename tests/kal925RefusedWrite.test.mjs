// #2492 / KAL-925: when the row rules refuse a viewer's write, PostgREST
// answers 200 with no rows. Every project write a viewer can reach asks for
// its rows back and treats no rows as "You can't edit this project.", and the
// screen takes the change back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  NO_EDIT_ACCESS_CODE,
  isNoEditAccessError,
  isZeroRowsSingleError,
  noEditAccessError,
  noEditAccessMessage,
  writeRefusedError,
} from '../src/lib/writeRefused.js';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

test('no rows back is a refused write', () => {
  const err = writeRefusedError({ data: [], error: null });
  assert.equal(err.code, NO_EDIT_ACCESS_CODE);
  assert.equal(err.message, "You can't edit this project.");
  assert.ok(isNoEditAccessError(err));
  assert.equal(writeRefusedError({ data: null, error: null }).code, NO_EDIT_ACCESS_CODE);
});

test('rows back is a write that landed', () => {
  assert.equal(writeRefusedError({ data: [{ id: 'a' }], error: null }), null);
  assert.equal(writeRefusedError({ data: { id: 'a' }, error: null }), null);
  assert.equal(writeRefusedError({ data: [{ id: 'a' }, { id: 'b' }], error: null }, { expected: 2 }), null);
});

test('fewer rows than asked for is refused (part of a bulk write)', () => {
  const err = writeRefusedError({ data: [{ id: 'a' }], error: null }, { expected: 2 });
  assert.equal(err.code, NO_EDIT_ACCESS_CODE);
});

test('.single() with no row (PGRST116, 0 rows) reads as refused, with the thing named', () => {
  const pgrst = { code: 'PGRST116', details: 'The result contains 0 rows', message: 'Cannot coerce the result to a single JSON object' };
  assert.ok(isZeroRowsSingleError(pgrst));
  const err = writeRefusedError({ data: null, error: pgrst }, { thing: 'document' });
  assert.equal(err.message, "You can't edit this document.");
  assert.equal(err.cause, pgrst);
  // Older wording, no details.
  assert.ok(isZeroRowsSingleError({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }));
});

test('other server errors pass through unchanged', () => {
  const many = { code: 'PGRST116', details: 'The result contains 2 rows', message: 'Cannot coerce' };
  assert.equal(isZeroRowsSingleError(many), false);
  assert.equal(writeRefusedError({ data: null, error: many }), many);
  const denied = { code: '42501', message: 'new row violates row-level security policy' };
  assert.equal(writeRefusedError({ data: null, error: denied }), denied);
  assert.equal(isNoEditAccessError(denied), false);
});

test('the words', () => {
  assert.equal(noEditAccessMessage(), "You can't edit this project.");
  assert.equal(noEditAccessError('document').message, "You can't edit this document.");
});

test('project writes a viewer can reach ask for their rows back and check them', () => {
  const items = read('src/projectItems/projectItemsData.js');
  assert.match(items, /from '\.\.\/lib\/writeRefused\.js'/);
  // Issue and task edits, archive, and comment delete.
  assert.match(items, /const err = writeRefusedError\(answer\);/);
  assert.match(items, /update\(\{ archived_at: stamp \}\)\.in\('id', chunk\)\.select\('id'\)/);
  assert.match(items, /writeRefusedError\(answer, \{ expected: ids\.length \}\)/);
  assert.match(items, /project_item_comments'\)\.delete\(\)\.eq\('id', commentId\)\.select\('id'\)/);

  const db = read('src/hooks/useDatabase.js');
  // Project rename: a refused rename no longer says "renamed somewhere else".
  assert.match(db, /if \(current && current\.name === expectedName\) throw noEditAccessError\('project'\);/);
  // Document rename.
  assert.match(db, /writeRefusedError\(answer, \{ thing: 'document' \}\)/);

  const settings = read('src/projectAccess/ProjectSettings.jsx');
  assert.match(settings, /update\(patch\)\.eq\('id', project\.id\)\.select\('id'\)/);

  const photos = read('src/projectPhotos/projectPhotosData.js');
  assert.equal((photos.match(/writeRefusedError\(answer\)/g) || []).length, 2);
  assert.match(photos, /const table = client\.from\('project_photo_links'\)/);
  assert.match(photos, /table\.delete\(\)\.eq\('project_id', projectId\)\.eq\('photo_id', photos\[0\]\)\.eq\('item_id', itemId\)\s*\.select\('photo_id, item_id'\)/);
  assert.match(photos, /adding \? result\.error : writeRefusedError\(result\)/);
  assert.match(photos, /row\.photo_id === photos\[0\] && row\.item_id === itemId/);

  // A refused unlink is shown, not just rolled back (Bugbot on #2514).
  assert.match(read('src/projectPhotos/ProjectPhotosPanel.jsx'), /const res = await data\.unlink\(p\.id, item\.id\); if \(res\?\.error\) showToast\(/);

  const dash = read('src/Dashboard.jsx');
  assert.equal((dash.match(/isNoEditAccessError\(err\) \? err\.message/g) || []).length, 2);
});

test('view-only issue fields look fixed, not like live lists', () => {
  const css = read('src/projectItems/projectItems.css');
  assert.match(css, /\.item-fields :is\(\.chrome-pill, \.item-native-select, \.item-date\):disabled/);
  assert.match(css, /\.item-fields \.chrome-pill:disabled \.chrome-pill__chevron \{ visibility: hidden; \}/);
});
