// KAL-1018: a drawing just marked up is the newest in Home's list on the way back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { followDocumentEdits } from '../src/services/documentLastEdited.js';

const edit = (target, documentId, occurredAt) => target.dispatchEvent(
  Object.assign(new Event('document-history:event-recorded'), { detail: { documentId, row: { occurred_at: occurredAt } } }),
);

test('an edit moves its own row, once a minute, and an older line never moves it back', () => {
  const target = new EventTarget();
  let rows = [{ id: 'a', updated_at: '2026-12-30T10:00:00Z' }, { id: 'b', updated_at: '2026-12-30T11:00:00Z' }];
  const stop = followDocumentEdits((change) => { rows = change(rows); }, target);

  edit(target, 'a', '2026-12-30T12:00:00Z');
  assert.deepEqual(rows.map((row) => row.updated_at), ['2026-12-30T12:00:00Z', '2026-12-30T11:00:00Z']);

  const kept = rows;
  edit(target, 'a', '2026-12-30T12:00:30Z');
  edit(target, 'a', '2026-12-30T09:00:00Z');
  edit(target, 'gone', '2026-12-30T12:30:00Z');
  edit(target, 'b', undefined);
  assert.equal(rows, kept, 'nothing to change makes no new list');

  stop();
  edit(target, 'a', '2026-12-30T13:00:00Z');
  assert.equal(rows, kept);
});
