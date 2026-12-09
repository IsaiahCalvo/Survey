// #2434: Vite wraps a dynamic import(...) in its preload helper, and when the
// import has a .then chained on it, the whole chain goes inside the wrapper.
// A rejection anywhere inside counts as a failed chunk, so main.jsx's
// vite:preloadError handler reloaded the page when the walk-list read failed.
// The walk helpers must load the module on its own and call it outside.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');

test('the walk reads are not chained inside the dynamic import', () => {
  assert.doesNotMatch(src, /import\(['"]\.\/suite\/walkthruHandoffRun\.js['"]\)\s*\.then/);
});

test('the module loads on its own, and the reads run on its result', () => {
  assert.match(src, /const loadWalkthruHandoff = \(\) => import\('\.\/suite\/walkthruHandoffRun\.js'\);/);
  assert.match(src, /const listWalkthruWalks = \(client\) => loadWalkthruHandoff\(\)\.then\(\(m\) => m\.listWalks\(client\)\);/);
  assert.match(src, /const readWalkthruWalk = \(client, id\) => loadWalkthruHandoff\(\)\.then\(\(m\) => m\.readWalk\(client, id\)\);/);
});
