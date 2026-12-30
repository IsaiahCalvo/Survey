// Main-thread side of workers/pageThumbWorker.js: pages drawn on their own
// thread from a copy of the file's bytes. One worker here; pageDrawPool.js
// shares the pages out between several.

// A worker holds its own copy of the file and its parsed pages: computers
// with cores to spare only (phones and tablets keep drawing previews on the
// viewer's own document), and files up to this size.
export const PAGE_THUMB_WORKER_MAX_BYTES = 200 * 1024 * 1024;

export function pageThumbWorkerSupported(env = globalThis) {
  if (typeof env.Worker !== 'function' || typeof env.OffscreenCanvas !== 'function') return false;
  if (typeof env.createImageBitmap !== 'function') return false;
  const cores = Number(env.navigator?.hardwareConcurrency) || 2;
  let touch = false;
  try { touch = Boolean(env.matchMedia?.('(pointer: coarse), (hover: none)')?.matches); } catch { touch = false; }
  return cores >= 4 && !touch;
}

/**
 * One drawing worker. Null when the browser refuses to start it.
 *   openFile(file, bytes)  → Promise<boolean>   (`bytes` are transferred: pass a copy)
 *   render(file, pageNumber, scale, rotation, { encode, annotations, uniform })
 *                          → Promise<{ bitmap, blob } | null>
 *   closeFile(file), destroy(), and `dead` once the thread has ended
 */
export function createPageThumbRenderer({ workerSrc, options = {}, createWorker } = {}) {
  let worker;
  try {
    worker = createWorker
      ? createWorker()
      : new Worker(new URL('../workers/pageThumbWorker.js', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  let seq = 0;
  let dead = false;
  const waiting = new Map(); // draw id -> resolve
  const opening = new Map(); // file -> resolve
  const destroy = () => {
    if (dead) return;
    dead = true;
    for (const resolve of waiting.values()) resolve(null);
    waiting.clear();
    for (const resolve of opening.values()) resolve(false);
    opening.clear();
    try { worker.postMessage({ type: 'close' }); } catch { /* gone */ }
    // Let pdf.js close its documents, then end the thread.
    setTimeout(() => { try { worker.terminate(); } catch { /* gone */ } }, 200);
  };
  worker.onerror = destroy;
  worker.onmessage = ({ data }) => {
    const message = data || {};
    if (message.type === 'opened' || message.type === 'open-failed') {
      const done = opening.get(message.file);
      opening.delete(message.file);
      done?.(message.type === 'opened');
    } else if (message.type === 'thumb' || message.type === 'thumb-failed') {
      const done = waiting.get(message.id);
      waiting.delete(message.id);
      if (!done) {
        try { message.bitmap?.close?.(); } catch { /* noop */ }
        return;
      }
      done(message.type === 'thumb' && message.bitmap ? { bitmap: message.bitmap, blob: message.blob || null } : null);
    }
  };
  const post = (message, transfer = []) => {
    try { worker.postMessage(message, transfer); return true; } catch { destroy(); return false; }
  };
  return {
    get dead() { return dead; },
    openFile(file, bytes) {
      if (dead) return Promise.resolve(false);
      return new Promise((resolve) => {
        opening.set(file, resolve);
        post({ type: 'open', file, bytes, workerSrc, options }, bytes?.buffer ? [bytes.buffer] : []);
      });
    },
    render(file, pageNumber, scale, rotation = 0, { encode = false, annotations = false, uniform = false } = {}) {
      if (dead) return Promise.resolve(null);
      const id = ++seq;
      return new Promise((resolve) => {
        waiting.set(id, resolve);
        post({ type: 'thumb', id, file, pageNumber, scale, rotation, encode, annotations, uniform });
      });
    },
    closeFile(file) { if (!dead) post({ type: 'close', file }); },
    destroy,
  };
}
