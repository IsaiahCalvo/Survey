// iPhone photos (HEIC) open where the browser itself can't draw them (#2496).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { pixelsFrom } from '../src/utils/heicPixels.js';
import { decodePicture, isHeicBytes, isHeicFile } from '../src/utils/heicPhoto.js';

const require = createRequire(import.meta.url);
const photo = new Uint8Array(fs.readFileSync(new URL('./fixtures/iphone-turned.heic', import.meta.url)));

test('a HEIC photo is told by its bytes, whatever its name or type', () => {
  assert.equal(isHeicBytes(photo), true);
  assert.equal(isHeicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), false);
  assert.equal(isHeicBytes(new Uint8Array(3)), false);
  assert.equal(isHeicFile({ name: 'IMG_2041.HEIC', type: '' }), true);
  assert.equal(isHeicFile({ name: 'a.jpg', type: 'image/jpeg' }), false);
});

test('a photo taken on its side comes out upright', async () => {
  const wasmBinary = fs.readFileSync(require.resolve('libheif-js/libheif-wasm/libheif.wasm'));
  const libheif = require('libheif-js/libheif-wasm/libheif.js')({ wasmBinary });
  // 240x160 with a red left half and a quarter turn: 160x240, red on top.
  const { width, height, pixels } = await pixelsFrom(libheif, photo);
  assert.deepEqual([width, height], [160, 240]);
  const at = (x, y) => [...pixels.slice((y * width + x) * 4, (y * width + x) * 4 + 3)];
  assert.ok(at(80, 20)[0] > 190 && at(80, 20)[1] < 30, `top is red: ${at(80, 20)}`);
  assert.ok(at(80, 220)[1] > 230, `foot is white: ${at(80, 220)}`);
  await assert.rejects(pixelsFrom(libheif, new Uint8Array(100)), /Not a readable HEIC photo/);
});

test('a picture the browser can draw never loads the photo reader', async (t) => {
  t.after(() => { delete globalThis.createImageBitmap; });
  globalThis.createImageBitmap = async () => ({ width: 5, height: 4 });
  assert.deepEqual(await decodePicture(new Blob([photo])), { width: 5, height: 4 });
  globalThis.createImageBitmap = async () => { throw new Error('InvalidStateError'); };
  await assert.rejects(decodePicture(new Blob([new Uint8Array(40)])), /InvalidStateError/);
});

test('a picked photo is read once; one the phone did not hand over is told apart from a bad picture', async () => {
  const { holdPicture } = await import('../src/utils/heicPhoto.js');
  let reads = 0;
  const bytes = async () => { reads += 1; if (reads === 1) throw new DOMException('gone', 'NotReadableError'); return new Uint8Array([1, 2]).buffer; };
  // The second look is at a cut of the file: the first way goes on failing.
  const lent = { name: 'a.jpg', type: 'image/jpeg', size: 2, arrayBuffer: bytes, slice: () => ({ arrayBuffer: bytes }) };
  const held = await holdPicture(lent);
  assert.deepEqual([held.name, held.type, held.size, reads], ['a.jpg', 'image/jpeg', 2, 2]);
  await held.arrayBuffer();
  assert.equal(reads, 2);
  await assert.rejects(holdPicture(new File([], 'empty.jpg')), (error) => error.notHandedOver === true);
});
