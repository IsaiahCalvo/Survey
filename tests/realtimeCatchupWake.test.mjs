// PR #2005 size gate: YDocProvider is in the first load, so it must not import
// annotationDocSync.js (that pulled ~120 KB into first load). It wakes pending
// catch-ups through realtimeCatchupWake.js, which annotationDocSync fills in.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('YDocProvider wakes catch-ups without importing annotationDocSync', () => {
  const src = readFileSync(new URL('../src/components/collab/YDocProvider.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /from ['"][^'"]*annotationDocSync\.js['"]/);
  assert.match(src, /from ['"]\.\.\/\.\.\/services\/realtimeCatchupWake\.js['"]/);
});

test('a wake does nothing before annotationDocSync loads, then reaches its retry', async () => {
  const wake = await import('../src/services/realtimeCatchupWake.js');
  wake.setRealtimeCatchupRetry(null);
  assert.doesNotThrow(() => wake.retryPendingRealtimeCatchups('doc-1'));
  const seen = [];
  wake.setRealtimeCatchupRetry((id) => seen.push(id));
  wake.retryPendingRealtimeCatchups('doc-1');
  assert.deepEqual(seen, ['doc-1']);
  const sync = await import('../src/services/annotationDocSync.js');
  wake.setRealtimeCatchupRetry(sync.retryPendingRealtimeCatchups);
  assert.doesNotThrow(() => wake.retryPendingRealtimeCatchups('no-such-doc'));
  const src = readFileSync(new URL('../src/services/annotationDocSync.js', import.meta.url), 'utf8');
  assert.match(src, /setRealtimeCatchupRetry\(retryPendingRealtimeCatchups\)/);
});
