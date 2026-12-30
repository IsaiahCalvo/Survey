// KAL-1053: with twelve plan sets open the browser's own store answered too
// late. The read inside a transaction failed first and was handled; the
// transaction's own failure had no listener and was reported as a crash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const STORES = { pdfByteCache: 'transactionResult', thumbnailStore: 'transactionResult', offlineDocuments: 'transactionResult', pageThumbStore: 'transactionResult', deviceFiles: 'committed' };

for (const [file, name] of Object.entries(STORES)) {
  test(`${file}: a transaction nobody waits for fails quietly, and still fails for whoever does wait`, async () => {
    const source = readFileSync(new URL(`../src/services/${file}.js`, import.meta.url), 'utf8');
    const start = source.indexOf(`function ${name}(transaction`);
    const body = source.slice(start, source.indexOf('\n}\n', start) + 2);
    const wait = new Function(`return (${body})`)();
    const unheard = []; const listen = (reason) => unheard.push(reason);
    process.on('unhandledRejection', listen);
    try {
      const left = { error: new Error('left') };
      wait(left, 10_000);
      left.onabort();
      await new Promise((resolve) => { setImmediate(resolve); });
      assert.deepEqual(unheard, []);
      const awaited = { error: new Error('awaited') };
      const outcome = wait(awaited, 10_000);
      awaited.onabort();
      await assert.rejects(outcome, /awaited/);
    } finally {
      process.off('unhandledRejection', listen);
    }
  });
}
