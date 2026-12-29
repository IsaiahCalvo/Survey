import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';

test('a page change is made here when its worker fails to load while the file is read (offline)', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([100, 200]);
  pdf.addPage([200, 300]);
  const bytes = await pdf.save();
  const sent = [];
  let worker;
  globalThis.Worker = class {
    constructor() { worker = this; }
    postMessage(message) { sent.push(message); }
    terminate() {}
  };
  try {
    const { mutatePdfPagesOffThread } = await import('../src/utils/pdfPageMutationOffThread.js');
    const result = await mutatePdfPagesOffThread(async () => {
      worker.onerror({ message: 'failed to load' });
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    }, [{ type: 'delete', page: 1 }]);
    assert.equal(sent.length, 0);
    assert.equal((await PDFDocument.load(result)).getPageCount(), 1);
  } finally {
    delete globalThis.Worker;
  }
});
