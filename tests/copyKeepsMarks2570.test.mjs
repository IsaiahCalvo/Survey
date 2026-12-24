// #2570: a copied document keeps the marks drawn on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cloneDocumentIntoProject } from '../src/home/cloneDocument.js';

const args = (extra = {}) => ({
  source: { id: 'doc-1', name: 'Plan.pdf', file_path: 'owner/plan.pdf', project_id: 'p1' },
  projectId: 'p2',
  userId: 'owner',
  makeId: () => '55555555-5555-4555-8555-555555555555',
  download: async () => new Blob(['%PDF-1.7']),
  upload: async (path) => ({ path }),
  computeSha: async () => 'sha',
  createDocument: async (row) => ({ ...row, id: row.id || 'doc-2' }),
  ...extra,
});

test('the marks of the document copied go onto the copy', async () => {
  const calls = [];
  const row = await cloneDocumentIntoProject(args({ copyMarks: async (from, to) => { calls.push([from, to]); } }));
  assert.deepEqual(calls, [['doc-1', row.id]]);
});

test('a copy that lost its marks is handed back to be removed', async () => {
  await assert.rejects(
    cloneDocumentIntoProject(args({ copyMarks: async () => { throw new Error('marks failed'); } })),
    (error) => {
      assert.equal(error.message, 'marks failed');
      assert.ok(error.recoveryValue?.id, 'the caller needs the row to take back');
      assert.ok(error.recoveryValue?.file_path);
      return true;
    },
  );
});
