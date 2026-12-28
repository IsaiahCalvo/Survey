// #1964 (Grok review): a slow or offline save left document_annotations on an
// older copy. Writes now go one at a time in edit order, and a copy turned off
// by network failures turns back on when the signal returns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');

test('#1964: marker-copy writes wait for the one before, and stop if a newer edit took over', () => {
  assert.match(src, /const surveySyncChainRef = useRef\(Promise\.resolve\(\)\);/);
  const run = src.slice(src.indexOf('const runSync = async () => {'), src.indexOf('const runSyncWrite = async () => {'));
  assert.match(run, /const priorWrite = surveySyncChainRef\.current;/);
  assert.match(run, /surveySyncChainRef\.current = new Promise/);
  assert.match(run, /await priorWrite;\s*if \(cancelled\) return;\s*await runSyncWrite\(\);/);
  assert.match(run, /finally \{\s*releaseWrite\(\);/);
  // The write itself still runs the same upsert-only projection.
  const write = src.slice(src.indexOf('const runSyncWrite = async () => {'), src.indexOf('const flushPendingSurveyMarkerSync'));
  assert.match(write, /syncAnnotationsToSupabase\(documentId, user\.id, surveyMarkers, \{\s*priorSurveyMarkers: null,/);
});

test('#1964: the effect-cleanup flush joins the same line', () => {
  const flush = src.slice(src.indexOf("appDebug('[DocumentSync] unmount flush"), src.indexOf("appDebug('[DocumentSync] unmount flush") + 1100);
  assert.match(flush, /Promise\.resolve\(priorWrite\)\s*\.then\(\(\) => \{[\s\S]*syncAnnotationsToSupabase/);
  assert.match(flush, /filter\(\(\[id\]\) => live\[id\]\)/, 'a marker the edit removed is not written back');
  assert.match(flush, /surveySyncChainRef\.current = flushWrite;/);
});

test('#1964: a copy turned off by network failures turns back on when the signal returns', () => {
  assert.match(src, /if \(!isRLSError && !nonRetryable\) syncNetworkDisabledRef\.current = true;\s*setDocumentSyncEnabled\(false\);/);
  const on = src.slice(src.indexOf('const onOnline = () => {'), src.indexOf("window.removeEventListener('online', onOnline)"));
  assert.match(on, /if \(!syncNetworkDisabledRef\.current\) return;/);
  assert.match(on, /if \(syncRLSErrorShownRef\.current \|\| syncStructuralAutoDisabledRef\.current\) return;/, 'never past a policy or schema stop');
  assert.match(on, /syncErrorCountRef\.current = 0;\s*setDocumentSyncEnabled\(true\);/);
  assert.match(src, /window\.addEventListener\('online', onOnline\);/);
});

test('#1964: in a line, a slow older write lands before a fast newer one', async () => {
  // The same queue shape as runSync, with a fake store.
  let chain = Promise.resolve();
  const stored = [];
  const write = (value, ms) => new Promise((r) => setTimeout(() => { stored.push(value); r(); }, ms));
  const enqueue = (value, ms, isCancelled = () => false) => {
    const prior = chain;
    let release;
    chain = new Promise((r) => { release = r; });
    return (async () => { try { await prior; if (isCancelled()) return; await write(value, ms); } finally { release(); } })();
  };
  await Promise.all([enqueue('first answer', 40), enqueue('second answer', 1)]);
  assert.deepEqual(stored, ['first answer', 'second answer']);
  assert.equal(stored.at(-1), 'second answer', 'the newest answer is the one kept');
  // A run whose edit was replaced while it waited sends nothing.
  stored.length = 0;
  let cancelled = false;
  const slow = enqueue('in flight', 20);
  const stale = enqueue('replaced', 1, () => cancelled);
  const fresh = enqueue('newest', 1);
  cancelled = true;
  await Promise.all([slow, stale, fresh]);
  assert.deepEqual(stored, ['in flight', 'newest']);
});
