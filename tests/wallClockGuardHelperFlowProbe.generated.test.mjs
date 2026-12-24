import test from 'node:test';
import assert from 'node:assert/strict';

test('probe: duration stored on an object property', () => {
  const timings = {};
  const startedAt = Date.now();
  let total = 0;
  for (let index = 0; index < 1e4; index += 1) total += index;
  timings.elapsed = Date.now() - startedAt;
  assert.ok(timings.elapsed < 3_600_000, `total ${total}`);
});
