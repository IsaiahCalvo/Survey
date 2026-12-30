import test from 'node:test';
import assert from 'node:assert/strict';
import { clonePage, keepUnchangedMarks } from '../src/utils/clonePage.js';
import { normalizeCanvasJsonForHistory } from '../src/utils/historyNormalization.js';

const mark = (id, extra = {}) => ({ type: 'rect', left: 1, data: { id }, ...extra });

test('a page to edit copies only the marks that will change', () => {
  const page = { version: 1, objects: [mark('a'), mark('b'), mark('c')] };
  const next = clonePage(page, ['1']);
  next.objects[1].data.note = 'x';
  next.objects.splice(0, 1);
  assert.equal(page.objects.length, 3);
  assert.equal(page.objects[1].data.note, undefined);
  assert.equal(next.objects[1], page.objects[2]);
  assert.equal(next.version, 1);
  assert.equal(clonePage(null), null);
});

test('a save keeps the marks it did not change as the same objects', () => {
  const page = { objects: [mark('a'), mark('b'), mark('c')] };
  const copy = structuredClone(page);
  copy.objects[1].left = 9;
  copy.objects.reverse();
  const saved = keepUnchangedMarks(copy, page);
  assert.equal(saved.objects[0], page.objects[2]);
  assert.equal(saved.objects[1].left, 9);
  assert.notEqual(saved.objects[1], page.objects[1]);
  assert.equal(saved.objects[2], page.objects[0]);
  assert.equal(keepUnchangedMarks(page, page), page);
  assert.equal(keepUnchangedMarks(null, page), null);
});

test('history clean-up gives back the same object when there is nothing to take off', () => {
  const clean = mark('a', { path: [['M', 1, 2], ['L', 3, 4]] });
  const dirty = mark('b', { hasControls: true, objects: [{ partType: 'knee', opacity: 1, evented: false }] });
  const page = { objects: [clean, dirty] };
  const out = normalizeCanvasJsonForHistory(page);
  assert.equal(out.objects[0], clean);
  assert.deepEqual(out.objects[1], mark('b', { objects: [{ partType: 'knee', opacity: 0 }] }));
  assert.equal(dirty.hasControls, true, 'the page handed in is left as it was');
  assert.equal(dirty.objects[0].opacity, 1);
  assert.equal(normalizeCanvasJsonForHistory({ objects: [clean] }).objects[0], clean);
});
