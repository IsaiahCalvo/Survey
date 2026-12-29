// KAL-1052: pictures whose name does not fit what is in them, and pictures
// whose end is missing.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { isCutOffPicture } from '../src/utils/heicPhoto.js';
import { __setSurveyMediaImageToolsForTests, preparePhotoForUpload } from '../src/services/surveyMediaService.js';

const jpeg = (...body) => [0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 1, 2, ...body];
const scan = [0xFF, 0xDA, 0, 4, 1, 2, 9, 9, 0xFF, 0, 9];
const exif = [0xFF, 0xE1, 0, 12, 0x45, 0x78, 0x69, 0x66, 0, 0, 0xFF, 0xD9, 7, 7];
const file = (bytes, name, type) => new File([new Uint8Array(bytes)], name, { type });

afterEach(() => __setSurveyMediaImageToolsForTests(null));

test('a picture without its end is cut off, one with more after its end is not', () => {
  assert.equal(isCutOffPicture(new Uint8Array(jpeg(...scan, 0xFF, 0xD9))), false);
  assert.equal(isCutOffPicture(new Uint8Array(jpeg(...scan, 0xFF, 0xD9, 5, 0xFF, 0xDA, 5))), false);
  assert.equal(isCutOffPicture(new Uint8Array(jpeg(...scan))), true);
  assert.equal(isCutOffPicture(new Uint8Array(jpeg(...exif, ...scan))), true, 'the preview in the header has an end of its own');
  assert.equal(isCutOffPicture(new Uint8Array(jpeg(0xFF, 0xE1, 9, 9, 1))), true);
  const png = [0x89, 0x50, 0x4E, 0x47, 13, 10, 26, 10, 0, 0, 0, 5, 0x49, 0x44, 0x41, 0x54, 1];
  assert.equal(isCutOffPicture(new Uint8Array(png)), true);
  assert.equal(isCutOffPicture(new Uint8Array([...png, 0, 0, 0, 0, 0x49, 0x45, 0x4E, 0x44, 1, 1, 1, 1])), false);
  assert.equal(isCutOffPicture(new TextEncoder().encode('GIF89a and some more')), false);
});

test('a marker photo goes by its bytes: no GPS place kept, no HEIC saved as a JPEG', async () => {
  __setSurveyMediaImageToolsForTests({
    decode: async () => ({ width: 40, height: 30 }),
    encodeJpeg: async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }),
  });
  const withPlace = file(jpeg(...exif, ...scan, 0xFF, 0xD9), 'door.png', 'image/png');
  const cleaned = await preparePhotoForUpload(withPlace, 'image/png');
  assert.notEqual(cleaned.blob, withPlace);
  assert.equal(cleaned.mime, 'image/jpeg');
  const heic = file([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0], 'door.jpg', 'image/jpeg');
  assert.notEqual((await preparePhotoForUpload(heic, 'image/jpeg')).blob, heic);
  const plain = file(jpeg(...scan, 0xFF, 0xD9), 'IMG_1.HEIC', 'image/heic');
  assert.deepEqual(await preparePhotoForUpload(plain, 'image/heic'), { blob: plain, mime: 'image/jpeg', width: 40, height: 30 });
});
