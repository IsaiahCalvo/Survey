// KAL-954: an editor's unmount commit closes only its own edit, never the
// edit that replaced it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { closeEditIfCurrent } from '../src/utils/closeEditIfCurrent.js';

test('closeEditIfCurrent closes the edit it belongs to', () => {
  const edit = { pageNumber: 1, index: 3, editType: 'text' };
  assert.equal(closeEditIfCurrent(edit)(edit), null);
});

test('closeEditIfCurrent leaves a newer edit open (a double-click on another box mid-typing)', () => {
  const old = { pageNumber: 1, index: 3, editType: 'text' };
  const next = { pageNumber: 1, index: 5, editType: 'text' };
  assert.equal(closeEditIfCurrent(old)(next), next);
  const newBox = { pageNumber: 1, index: null, editType: 'text', isNewText: true };
  assert.equal(closeEditIfCurrent(old)(newBox), newBox);
});

test('closeEditIfCurrent keeps an already closed edit closed', () => {
  assert.equal(closeEditIfCurrent({ pageNumber: 1 })(null), null);
});

test('PDFViewer closes text edits only through closeEditIfCurrent in the editor host', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  const start = src.indexOf('onEditCommit={(updatedJSON, commitMeta) => {');
  const end = src.indexOf('onLivePreview={(json) => {', start);
  assert.ok(start > 0 && end > start, 'editor host found');
  const host = src.slice(start, end);
  assert.equal((host.match(/setEditingAnnotation\(null\)/g) || []).length, 0);
  assert.equal((host.match(/setEditingAnnotation\(closeEditIfCurrent\(editingAnnotation\)\)/g) || []).length, 4);
});
