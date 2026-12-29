// KAL-1051: a PDF opened before its reader had come down, with no internet,
// left every later PDF failing until a reload, and was called damaged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkPickedPdf, LOCKED_PDF_ERROR, PDF_READER_ERROR, UNREADABLE_PDF_ERROR } from '../src/home/pdfPickCheck.js';
import { failureReason } from '../src/utils/failureWords.js';
import { decodePicture } from '../src/utils/heicPhoto.js';

const module64 = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;

test('a reader that did not come down is asked for again, and pdf.js never sees the failure', async (t) => {
  const source = readFileSync(new URL('../src/utils/pdfWorkerConfig.js', import.meta.url), 'utf8')
    .replace("import './readableStreamAsyncIterator.js';", '')
    .replace("'pdfjs-dist/legacy/build/pdf.mjs'", JSON.stringify(module64('export const GlobalWorkerOptions = {};')))
    .replace("'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'", JSON.stringify(module64("export default '/assets/pdf.worker.mjs';")));
  const { loadPdfjs } = await import(module64(source));
  const fetchWas = globalThis.fetch;
  t.after(() => { globalThis.fetch = fetchWas; delete globalThis.location; });
  globalThis.location = { protocol: 'https:' };
  let asked = 0;
  globalThis.fetch = async () => { asked += 1; throw new TypeError('Failed to fetch'); };
  await assert.rejects(loadPdfjs(), /Failed to fetch/);
  globalThis.fetch = async (url) => { asked += 1; assert.equal(url, '/assets/pdf.worker.mjs'); return new Response('worker'); };
  const pdfjs = await loadPdfjs();
  assert.equal(pdfjs.GlobalWorkerOptions.workerSrc, '/assets/pdf.worker.mjs');
  assert.equal(await loadPdfjs(), pdfjs);
  assert.equal(asked, 2, 'once it is here it is not asked for again');
});

test('a picked PDF is called damaged only when the file itself is at fault', async () => {
  const file = { name: 'plan.pdf', type: 'application/pdf', size: 9 };
  const readBytes = async () => new TextEncoder().encode('%PDF-1.7\n');
  const errorFor = async (message) => (await checkPickedPdf(file, { readBytes, countPages: async () => { throw new Error(message); } })).error;
  for (const message of ['Failed to fetch', 'Load failed', 'Setting up fake worker failed: "Failed to fetch dynamically imported module: x".', 'Importing a module script failed.']) {
    assert.equal(await errorFor(message), PDF_READER_ERROR, message);
  }
  assert.equal(await errorFor('Invalid PDF structure.'), UNREADABLE_PDF_ERROR);
  assert.equal(await errorFor('No password given'), LOCKED_PDF_ERROR);
});

test('code that could not come down reads as a connection problem in every browser', () => {
  for (const message of ['Failed to fetch dynamically imported module: https://x/a.js', 'Importing a module script failed.', 'error loading dynamically imported module: https://x/a.js']) {
    assert.equal(failureReason(new Error(message), { isOnline: false }), 'You’re offline. Connect and try again.');
  }
});

test('an iPhone photo is not called unreadable when only its reader is missing', async (t) => {
  const { createImageBitmap: drawWas, Worker: workerWas } = globalThis;
  t.after(() => { globalThis.createImageBitmap = drawWas; globalThis.Worker = workerWas; });
  globalThis.createImageBitmap = async () => { throw new Error('InvalidStateError'); };
  globalThis.Worker = class { postMessage() { queueMicrotask(() => this.onerror()); } terminate() {} };
  const photo = readFileSync(new URL('./fixtures/iphone-turned.heic', import.meta.url));
  await assert.rejects(decodePicture(new Blob([photo])), (error) => error.readerMissing === true && /Check your connection/.test(error.message));
});
