import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { readRawPdfAnnotations } from '../src/utils/pdfAnnotationImporter.js';
import {
  createRawAnnotationReader,
  RAW_ANNOTATIONS_WORKER_MIN_BYTES,
} from '../src/utils/pdfRawAnnotationsOffThread.js';

async function markedPdf() {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([600, 400]);
  const { context } = pdf;
  const look = context.register(context.flateStream('1 0 0 RG 2 w 10 10 m 90 60 l S', {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 70], Matrix: [1, 0, 0, 1, 0, 0],
  }));
  const ink = context.register(context.obj({
    Type: 'Annot', Subtype: 'Ink', Rect: [100, 100, 200, 170], InkList: [[110, 110, 190, 160]],
    C: [1, 0, 0], NM: PDFString.of('ink-1'), AP: { N: look }, BS: { W: 2, S: 'S' },
  }));
  page.node.set(PDFName.of('Annots'), context.obj([ink]));
  return pdf.save();
}

const big = new Uint8Array(RAW_ANNOTATIONS_WORKER_MIN_BYTES);

function fakeWorker(answer) {
  const made = [];
  const start = () => {
    const worker = {
      terminated: false,
      terminate() { this.terminated = true; },
      postMessage({ requestId, bytes }) { queueMicrotask(() => answer(worker, requestId, bytes)); },
    };
    made.push(worker);
    return worker;
  };
  return { start, made };
}

test('what is read can be handed over by a worker unchanged', async () => {
  const read = await readRawPdfAnnotations(await markedPdf());
  assert.equal(read.rawAnnotationIndex.metadataById.size > 0, true);
  assert.deepEqual(structuredClone(read), read);
});

test('a big file is read by the worker, and the page keeps its bytes', async () => {
  const { start, made } = fakeWorker((worker, requestId, bytes) => {
    worker.onmessage({ data: { requestId, result: { size: bytes.byteLength } } });
  });
  const read = createRawAnnotationReader({
    start, supported: () => true, onMainThread: () => assert.fail('read on the page'), idleMs: 0,
  });
  assert.deepEqual(await Promise.all([read(big), read(big.buffer)]), [{ size: big.length }, { size: big.length }]);
  assert.equal(big.byteLength, RAW_ANNOTATIONS_WORKER_MIN_BYTES);
  assert.equal(made.length, 1);
  await new Promise((resolve) => { setTimeout(resolve, 5); });
  assert.equal(made[0].terminated, true, 'it goes when nothing asks');
  await read(big);
  assert.equal(made.length, 2, 'and starts again for the next file');
});

test('a small file is read on the page', async () => {
  const { start, made } = fakeWorker(() => {});
  const read = createRawAnnotationReader({ start, supported: () => true, onMainThread: async () => 'page' });
  assert.equal(await read(new Uint8Array(10)), 'page');
  assert.equal(await read(null), 'page');
  assert.equal(made.length, 0);
});

test('a worker that fails leaves the reading to the page', async () => {
  const unreachable = fakeWorker((worker) => worker.onerror(new Error('no internet')));
  const read = createRawAnnotationReader({ start: unreachable.start, supported: () => true, onMainThread: async () => 'page' });
  assert.deepEqual(await Promise.all([read(big), read(big)]), ['page', 'page']);
  assert.equal(await read(big), 'page');
  assert.equal(unreachable.made.length, 1, 'it is not tried again');

  const refuses = fakeWorker((worker, requestId) => worker.onmessage({ data: { requestId, error: 'could not be cloned' } }));
  const again = createRawAnnotationReader({ start: refuses.start, supported: () => true, onMainThread: async () => 'page', idleMs: 0 });
  assert.equal(await again(big), 'page');

  const none = createRawAnnotationReader({ start: () => { throw new Error('blocked'); }, supported: () => true, onMainThread: async () => 'page' });
  assert.equal(await none(big), 'page');
});
