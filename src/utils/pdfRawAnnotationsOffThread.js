// readRawPdfAnnotations in a Web Worker for a file big enough to be felt.
// Anything that goes wrong there (no worker, its file not loaded offline, a
// reply that can't be copied) reads the file on the main thread instead: the
// result is the same either way.
import { readRawPdfAnnotations } from './pdfAnnotationImporter.js';

// A smaller file is read faster than a worker starts.
export const RAW_ANNOTATIONS_WORKER_MIN_BYTES = 400 * 1024;
// The worker holds the parsed file, so it goes once nothing has asked for a while.
const IDLE_MS = 10_000;

const startWorker = () => (
  new Worker(new URL('../workers/pdfRawAnnotationsWorker.js', import.meta.url), { type: 'module' })
);

export function createRawAnnotationReader({
  start = startWorker,
  supported = () => typeof Worker !== 'undefined',
  onMainThread = readRawPdfAnnotations,
  idleMs = IDLE_MS,
} = {}) {
  let worker = null;
  let broken = false;
  let idleTimer = 0;
  let nextRequestId = 1;
  const pending = new Map();

  const stop = () => {
    clearTimeout(idleTimer);
    try { worker?.terminate(); } catch { /* already gone */ }
    worker = null;
  };
  const giveUp = () => {
    broken = true;
    stop();
    const waiting = [...pending.values()];
    pending.clear();
    waiting.forEach((settle) => settle(null));
  };
  const settleOne = (data) => {
    const settle = pending.get(data?.requestId);
    if (!settle) return;
    pending.delete(data.requestId);
    settle(data.result || null);
    if (pending.size === 0) {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(stop, idleMs);
      idleTimer.unref?.();
    }
  };

  const inWorker = (bytes) => new Promise((resolve) => {
    if (broken || !supported()) { resolve(null); return; }
    try {
      if (!worker) {
        worker = start();
        worker.onmessage = ({ data }) => settleOne(data);
        worker.onerror = giveUp;
        worker.onmessageerror = giveUp;
      }
      clearTimeout(idleTimer);
      const requestId = nextRequestId;
      nextRequestId += 1;
      pending.set(requestId, resolve);
      // The page keeps its own copy: pdf.js and an export still read it.
      const copy = bytes.slice();
      worker.postMessage({ requestId, bytes: copy }, [copy.buffer]);
    } catch {
      giveUp();
      resolve(null);
    }
  });

  return async function readRawAnnotations(rawBytes) {
    const bytes = rawBytes instanceof ArrayBuffer ? new Uint8Array(rawBytes) : rawBytes;
    if (bytes instanceof Uint8Array && bytes.byteLength >= RAW_ANNOTATIONS_WORKER_MIN_BYTES) {
      const result = await inWorker(bytes);
      if (result) return result;
    }
    return onMainThread(rawBytes);
  };
}

export const readRawAnnotationsOffThread = createRawAnnotationReader();
