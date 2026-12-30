import test from 'node:test';
import assert from 'node:assert/strict';
import { packPageSizes, unpackPageSizes } from '../src/utils/pageSizeRuns.js';

const small = { w: 612, h: 792 };
const wide = { w: 1224.004, h: 792 };

test('a set of mixed sheets keeps every size, in a short record', () => {
  const runs = packPageSizes([small, small, wide, small]);
  assert.deepEqual(runs, [[612, 792, 2], [1224, 792, 1], [612, 792, 1]]);
  assert.deepEqual(unpackPageSizes(runs, 4), [small, small, { w: 1224, h: 792 }, small]);
});

test('one size, no size and too many changes of size keep nothing', () => {
  assert.equal(packPageSizes([small, small]), null);
  assert.equal(packPageSizes([]), null);
  assert.equal(packPageSizes([small, { w: 0, h: 5 }]), null);
  assert.equal(packPageSizes(Array.from({ length: 400 }, (_, i) => (i % 2 ? small : wide))), null);
});

test('a record for another number of pages, or a broken one, is not used', () => {
  const runs = [[612, 792, 2], [1224, 792, 1]];
  assert.equal(unpackPageSizes(runs, 4), null);
  assert.equal(unpackPageSizes([[612, 792, 1e9], [1, 1, 1]], 3), null);
  assert.equal(unpackPageSizes(null, 3), null);
});
