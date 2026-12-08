// #2380: WebKit on iOS lacks ReadableStream async iteration, which pdf.js 6's
// getTextContent() needs, so PDF search found nothing on the phone apps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { installReadableStreamAsyncIterator } from '../src/utils/readableStreamAsyncIterator.js';

// A ReadableStream as WebKit has it: the reader API, no async iterator.
function webkitLikeStream() {
  class WebKitReadableStream extends ReadableStream {}
  Object.defineProperty(WebKitReadableStream.prototype, Symbol.asyncIterator, { value: undefined, configurable: true, writable: true });
  Object.defineProperty(WebKitReadableStream.prototype, 'values', { value: undefined, configurable: true, writable: true });
  return WebKitReadableStream;
}

const chunks = (Ctor, items, onCancel) => new Ctor({
  start(controller) { for (const item of items) controller.enqueue(item); controller.close(); },
  cancel: onCancel,
});

test('adds for-await reading where the engine lacks it, and reads every chunk', async () => {
  const Ctor = webkitLikeStream();
  assert.equal(typeof Ctor.prototype[Symbol.asyncIterator], 'undefined');
  assert.equal(installReadableStreamAsyncIterator(Ctor), true);
  const seen = [];
  for await (const value of chunks(Ctor, [{ items: ['KITCHEN'] }, { items: ['BATH'] }])) seen.push(...value.items);
  assert.deepEqual(seen, ['KITCHEN', 'BATH']);
});

test('breaking out early cancels the stream and frees it', async () => {
  const Ctor = webkitLikeStream();
  installReadableStreamAsyncIterator(Ctor);
  let cancelled = false;
  const stream = new Ctor({ pull(controller) { controller.enqueue(1); }, cancel() { cancelled = true; } });
  for await (const value of stream) { assert.equal(value, 1); break; }
  assert.equal(cancelled, true);
  assert.equal(stream.locked, false);
});

test('a read error reaches the caller and frees the stream', async () => {
  const Ctor = webkitLikeStream();
  installReadableStreamAsyncIterator(Ctor);
  const stream = new Ctor({ pull(controller) { controller.error(new Error('worker gone')); } });
  await assert.rejects(async () => { for await (const _ of stream) { /* none */ } }, /worker gone/);
  assert.equal(stream.locked, false);
});

test('leaves an engine that already has it alone', () => {
  assert.equal(installReadableStreamAsyncIterator(ReadableStream), false);
});

test('the app installs it before anything else runs', () => {
  const main = readFileSync(resolve('src/main.jsx'), 'utf8');
  const at = main.indexOf("import './utils/readableStreamAsyncIterator';");
  assert.ok(at > 0 && at < main.indexOf('import {'), 'imported among the first polyfills in main.jsx');
});
