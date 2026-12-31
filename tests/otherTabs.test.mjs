// KAL-1053: one file open in two tabs with no account. Both kept their marks,
// but neither showed the other's until a reload.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { shareWithOtherTabs } from '../src/services/otherTabs.js';

const FROM_OTHER = Symbol('other tab');
const tab = (name) => {
  const doc = new Y.Doc();
  let heard = 0;
  const stop = shareWithOtherTabs({ name, doc, isEdit: (origin) => origin !== FROM_OTHER, onUpdate: (update) => { heard += 1; Y.applyUpdate(doc, update, FROM_OTHER); } });
  return { marks: doc.getMap('marks'), stop, heard: () => heard };
};
const until = async (ready) => { for (let i = 0; i < 200 && !ready(); i += 1) await new Promise((done) => setTimeout(done, 5)); };

test('a mark drawn or erased in one tab shows in the other, once', async () => {
  const [a, b] = [tab('doc-1'), tab('doc-1')];
  a.marks.set('one', 1);
  await until(() => b.marks.has('one'));
  b.marks.set('two', 2);
  await until(() => a.marks.has('two'));
  assert.deepEqual([a.marks.size, b.marks.size], [2, 2]);
  b.marks.delete('one');
  await until(() => !a.marks.has('one'));
  assert.equal(a.marks.has('one'), false);
  assert.ok(a.heard() + b.heard() < 6, 'a change is not sent back');
  a.stop(); b.stop();
});

test('a tab that opens later gets what the store did not have yet; another file hears nothing', async () => {
  const [a, other] = [tab('doc-2'), tab('doc-3')];
  a.marks.set('one', 1);
  const b = tab('doc-2');
  await until(() => b.marks.has('one'));
  assert.equal(b.marks.get('one'), 1);
  assert.equal(other.marks.size, 0);
  a.stop();
  a.marks.set('late', 1);
  b.marks.set('two', 2);
  await new Promise((done) => setTimeout(done, 40));
  assert.deepEqual([b.marks.has('late'), a.marks.has('two')], [false, false]);
  b.stop(); other.stop();
});
