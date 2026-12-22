import test from 'node:test';
import assert from 'node:assert/strict';
import { settleWithin } from '../src/utils/settleWithin.js';
import { createPagePreviewSession } from '../src/utils/pagePreviewSession.js';
import { pdfFileStamp, setPdfFileStamp } from '../src/utils/pdfFileStamp.js';

// Timers still running after `run`, by delay.
async function timersLeft(run) {
  const { setTimeout: realSet, clearTimeout: realClear } = globalThis;
  const live = new Map();
  globalThis.setTimeout = (fn, ms, ...rest) => {
    const id = realSet(() => { live.delete(id); fn(...rest); }, ms);
    live.set(id, ms);
    return id;
  };
  globalThis.clearTimeout = (id) => { live.delete(id); realClear(id); };
  try {
    await run();
    await new Promise((resolve) => setImmediate(resolve));
    return [...live.values()];
  } finally {
    for (const id of live.keys()) realClear(id);
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  }
}

test('settleWithin gives the value, the fallback when late, and the rejection', async () => {
  assert.equal(await settleWithin(Promise.resolve('here'), 1000, 'late'), 'here');
  assert.equal(await settleWithin(new Promise(() => {}), 5, 'late'), 'late');
  await assert.rejects(settleWithin(Promise.reject(new Error('no')), 1000, 'late'), /no/);
});

// #2598: a wait on a file's bytes must not hold a closed file until it fires.
test('no timer is left once a file and its stamp are here', async () => {
  const base = {
    getDownloadInfo: async () => ({ length: 3 }),
    getData: async () => new Uint8Array([1, 2, 3]),
  };
  const store = { isDisabled: true, loadDoc: async () => [], putPages: async () => {} };
  const left = await timersLeft(async () => {
    const session = createPagePreviewSession(base, { store });
    await session.kept();
    setPdfFileStamp(base, Promise.resolve('f00d'));
    assert.equal(await pdfFileStamp(base, { waitMs: 60_000 }), 'f00d');
  });
  assert.deepEqual(left, []);
});
