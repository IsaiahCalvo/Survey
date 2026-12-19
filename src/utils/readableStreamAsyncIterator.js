// #2380: pdf.js 6 reads a page's text with `for await (... of readableStream)`
// (PDFPageProxy.getTextContent). WebKit on iOS has no async iterator on
// ReadableStream, so every text read threw ("Error loading page 1 text data")
// and PDF search found nothing on the iPhone and iPad apps while Chromium and
// Electron found it. This adds the standard `values()` / `[Symbol.asyncIterator]`
// (WHATWG Streams) where the engine lacks them. It is a no-op where they exist.

function values({ preventCancel = false } = {}) {
  const reader = this.getReader();
  let finished = false;
  const release = () => {
    if (finished) return;
    finished = true;
    try { reader.releaseLock(); } catch { /* already released */ }
  };
  return {
    async next() {
      if (finished) return { done: true, value: undefined };
      try {
        const result = await reader.read();
        if (result.done) release();
        return result;
      } catch (error) {
        release();
        throw error;
      }
    },
    async return(value) {
      if (!finished) {
        if (!preventCancel) {
          const cancelled = reader.cancel(value);
          release();
          await cancelled;
        } else {
          release();
        }
      }
      return { done: true, value };
    },
    [Symbol.asyncIterator]() { return this; },
  };
}

export function installReadableStreamAsyncIterator(ReadableStreamCtor = globalThis.ReadableStream) {
  if (typeof ReadableStreamCtor !== 'function' || typeof Symbol.asyncIterator !== 'symbol') return false;
  const proto = ReadableStreamCtor.prototype;
  if (typeof proto[Symbol.asyncIterator] === 'function') return false;
  const own = { writable: true, configurable: true, enumerable: false };
  if (typeof proto.values !== 'function') Object.defineProperty(proto, 'values', { ...own, value: values });
  Object.defineProperty(proto, Symbol.asyncIterator, { ...own, value: proto.values });
  return true;
}

installReadableStreamAsyncIterator();
