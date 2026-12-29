// A long pick sent as one request was turned down whole: the ids are in the
// web address. They go in groups of 100, and what succeeded is reported.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inIdChunks } from '../src/utils/inIdChunks.js';

const ids = Array.from({ length: 250 }, (_, i) => `id-${i}`);

test('250 ids go as three requests and come back as one list', async () => {
  const sizes = [];
  const { data, error } = await inIdChunks([...ids, 'id-0'], async (chunk) => {
    sizes.push(chunk.length);
    return { data: chunk.map((id) => ({ id })), error: null };
  });
  assert.deepEqual(sizes, [100, 100, 50]);
  assert.equal(error, null);
  assert.deepEqual(data.map((row) => row.id), ids);
});

test('it stops at a failure and still says which rows went through', async () => {
  let calls = 0;
  const { data, error } = await inIdChunks(ids, async (chunk) => {
    calls += 1;
    return calls === 2 ? { data: null, error: { message: 'no' } } : { data: chunk.map((id) => ({ id })), error: null };
  });
  assert.equal(calls, 2);
  assert.equal(error.message, 'no');
  assert.equal(data.length, 100);
});

test('no ids, no request', async () => {
  assert.deepEqual(await inIdChunks([], () => assert.fail('asked')), { data: [], error: null });
});
