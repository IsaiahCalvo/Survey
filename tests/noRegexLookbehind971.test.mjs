// Safari before 16.4 can't read a regex lookbehind: one in src/ stops its whole
// file from loading there, so none may ship (KAL-971).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('no source file uses a regex lookbehind', () => {
  const src = new URL('../src/', import.meta.url).pathname;
  const bad = fs.readdirSync(src, { recursive: true })
    .filter((f) => /\.(js|jsx)$/.test(f))
    .filter((f) => /\(\?<[=!]/.test(fs.readFileSync(path.join(src, f), 'utf8')));
  assert.deepEqual(bad, []);
});
