import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readProjectRows } from '../src/projectItems/projectItemPages.js';

function source(read) {
  return () => ({
    order(key, options) {
      assert.equal(key, 'id');
      assert.equal(options.ascending, true);
      return { range: read };
    },
  });
}

test('project registers and conversations read beyond silent server limits', async () => {
  const records = Array.from({ length: 5011 }, (_, id) => ({ id }));
  const { data } = await readProjectRows(source((start, end) => {
    assert.equal(end - start, 499);
    return { data: records.slice(start, start + 301) };
  }));
  assert.deepEqual(data, records);
});

test('no incomplete register on a failed page, a repeated page, or missing rows', async () => {
  for (const response of [{ error: new Error('Offline') }, { data: [{ id: 1 }] }, { data: null }, { data: [null] }]) {
    const result = await readProjectRows(source(start => start ? response : { data: [{ id: 1 }] }));
    assert.ok(result.error);
    assert.equal(result.data, undefined);
  }
});

test('a list that moves under the read is read again, so one new issue does not stop the export', async () => {
  let records = Array.from({ length: 400 }, (_, i) => ({ id: i + 1 }));
  let reads = 0;
  const { data, error } = await readProjectRows(source((start) => {
    reads += 1;
    const page = records.slice(start, start + 300);
    if (reads === 1) records = [{ id: 0 }, ...records];
    return { data: page };
  }));
  assert.equal(error, undefined);
  assert.deepEqual(data, records);
});
