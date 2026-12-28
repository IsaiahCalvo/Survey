import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withFileMarks, withoutFileMarks } from '../src/utils/fileMarks.js';

const marks = { 1: [{ id: '5R', pdfAnnotationId: '5R', type: 'rect' }, { type: 'path' }], 3: [{ id: '9R', pdfAnnotationId: '9R', type: 'rect' }] };
const ids = (byPage, page) => (byPage[page]?.objects || []).map((o) => o.id);

test('the marks inside a file lie under what is there, once, and leave out deleted ones', () => {
  const store = { 1: { version: 'x', objects: [{ id: 'mine' }] } };
  const shown = withFileMarks(store, marks);
  assert.deepEqual(ids(shown, 1), ['5R', 'pdf-embedded-1-1', 'mine']);
  assert.deepEqual(ids(shown, 3), ['9R']);
  assert.deepEqual(ids(store, 1), ['mine']);
  assert.equal(withFileMarks(shown, marks), shown);
  assert.deepEqual(ids(withFileMarks({}, marks, [{ pageNumber: 3, pdfAnnotationId: '9R' }]), 3), []);
});

test('nothing of them reaches the store, but a mark it already holds stays', () => {
  const store = { 1: { objects: [{ id: 'mine' }] } };
  const shown = withFileMarks(store, marks);
  const saved = withoutFileMarks(shown, marks);
  assert.deepEqual(ids(saved, 1), ['mine']);
  assert.deepEqual(ids(saved, 3), []);
  assert.deepEqual(ids(withoutFileMarks(shown, marks, (id) => id === '5R'), 1), ['5R', 'mine']);
  assert.equal(withoutFileMarks(store, marks), store);
});
