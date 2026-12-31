// Survey #2108: a job file made in Survey carries the photos on its markers, under
// the names Walkthru writes (KvjobMedia) and Plot reads (collectMedia).
import test from 'node:test';
import assert from 'node:assert/strict';
import { exportSurveyJob } from '../src/suite/surveyJobExport.js';
import { jobPhotos, openJobFile } from '../src/suite/jobPackage.js';
import { __setSurveyMediaClientForTests, readSurveyMedia } from '../src/services/surveyMediaService.js';

const bounds = { x: 20, y: 40, width: 10, height: 10 };
const photo = (id, extra) => ({ id, kind: 'photo', mime: 'image/jpeg', path: `doc/m/${id}.jpg`, name: 'Photo', size: 5, createdAt: '2026-12-20T10:00:00.000Z', ...extra });

async function send(markers, { readMedia, pdf = new Blob(['PDF']) } = {}) {
  const said = [];
  const blob = await exportSurveyJob({
    project: { id: 'p', name: 'Job' }, documents: [{ id: 'doc', name: 'Plan.pdf' }],
    pageSizes: async () => (index) => (index === 1 ? { width: 100, height: 200 } : null),
    categoryOf: () => ({ categoryName: 'Camera' }),
    readDocument: async () => ({ pdf, markers, annotationsByPage: {} }),
    readMedia: readMedia || (async (ref) => new Blob([`bytes of ${ref.id}`])),
    onMediaLeftOut: (sentence) => said.push(sentence),
  });
  return { ...(await openJobFile(await blob.arrayBuffer())), said };
}

test('a marker photo goes into media/ and its device names it', async () => {
  const { manifest, zip, said } = await send({
    a: { id: 'a', suiteId: 'dev-a', name: 'C1', pageNumber: 1, bounds, note: { text: 'Inspect', media: [
      photo('sig', { lineId: 'l2', mime: 'image/png', name: 'Signed off signature' }), photo('line', { lineId: 'l1' }), photo('own'),
      photo('clip', { kind: 'video', mime: 'video/mp4', path: 'doc/m/clip.mp4' }),
    ] } },
    b: { id: 'b', name: 'C2', pageNumber: 1, bounds, note: { photos: [{ name: 'Old', dataUrl: 'data:image/png;base64,aGVsbG8=' }] } },
    c: { id: 'c', name: 'C3', pageNumber: 1, bounds },
  });
  // The device's own photo first: Plot shows the first one. A signature stays.
  assert.deepEqual(manifest.items.map((item) => item.mediaIds), [['own', 'clip', 'line'], ['b-legacy-photo-0'], []]);
  assert.deepEqual(manifest.media[0], {
    mediaId: 'own', kind: 'photo', file: 'media/own.jpg', capturedAt: '2026-12-20T10:00:00.000Z',
    suiteId: 'dev-a', source: { app: 'survey', nativeId: 'own', version: 1 },
  });
  assert.equal(await zip.file('media/own.jpg').async('string'), 'bytes of own');
  assert.ok(zip.file('media/clip.mp4') && zip.file('media/b-legacy-photo-0.png'));
  // Plot's rule for a safe media path (device.ts isJobMediaPath).
  for (const { file } of manifest.media) assert.match(file, /^media\/[A-Za-z0-9][A-Za-z0-9._-]*$/);
  assert.deepEqual(jobPhotos(manifest).map((p) => p.caption), ['C1', 'C1', 'C2']);
  assert.deepEqual(said, []);
});

test('photos that take the job over 150 MB stay out, in one sentence, and the rest of the job still goes', async () => {
  const big = photo('big', { size: 151 * 1024 * 1024 });
  const markers = { a: { id: 'a', name: 'C1', pageNumber: 1, bounds, note: { media: [big, photo('small')] } }, b: { id: 'b', name: 'C2', pageNumber: 1, bounds, note: { media: [photo('big2', { size: 151 * 1024 * 1024 })] } } };
  const { manifest, said } = await send(markers, { readMedia: async (ref) => (ref.id.startsWith('big') ? assert.fail('a photo that cannot fit was downloaded') : new Blob(['x'])) });
  assert.deepEqual([manifest.items[0].mediaIds, manifest.items[1].mediaIds, manifest.items[1].tag], [['small'], [], 'C2']);
  assert.deepEqual(said, ['2 photos or videos did not fit in one send, so they were left out.']);
});

test('a photo that cannot be read is left out and counted', async () => {
  const markers = { a: { id: 'a', name: 'C1', pageNumber: 1, bounds, note: { media: [photo('gone'), photo('here')] } } };
  const { manifest, said } = await send(markers, { readMedia: async (ref) => { if (ref.id === 'gone') throw new Error('404'); return new Blob(['x']); } });
  assert.deepEqual(manifest.items[0].mediaIds, ['here']);
  assert.deepEqual(manifest.media.map((m) => m.mediaId), ['here']);
  assert.deepEqual(said, ['1 photo or video could not be read, so it was left out.']);
});

test('a stored photo is read through its signed link, an old one from the note', async (t) => {
  t.after(() => __setSurveyMediaClientForTests(null));
  __setSurveyMediaClientForTests({ storage: { from: (bucket) => ({ createSignedUrl: async (path) => ({ data: { signedUrl: `data:text/plain,${bucket}/${path}` } }) }) } });
  assert.equal(await (await readSurveyMedia(photo('own'))).text(), 'survey-media/doc/m/own.jpg');
  assert.equal(await (await readSurveyMedia({ legacyDataUrl: 'data:image/png;base64,aGVsbG8=' })).text(), 'hello');
});

test('a web filter’s page is never taken for a photo (KAL-1053)', async (t) => {
  t.after(() => __setSurveyMediaClientForTests(null));
  __setSurveyMediaClientForTests({ storage: { from: () => ({ createSignedUrl: async (path) => ({ data: { signedUrl: `data:text/html,<p>Blocked</p>${path}` } }) }) } });
  assert.equal(await readSurveyMedia(photo('filtered')), null);
});

test('photos are read four at a time and still land in their own order (KAL-1055)', async () => {
  let now = 0;
  let most = 0;
  const ids = Array.from({ length: 10 }, (_, i) => `p${i}`);
  const { manifest, said } = await send({ a: { id: 'a', name: 'C1', pageNumber: 1, bounds, note: { media: ids.map((id) => photo(id)) } } }, {
    readMedia: async (ref) => {
      now += 1;
      most = Math.max(most, now);
      // The first ones take the longest.
      await new Promise((done) => setTimeout(done, 20 - Number(ref.id.slice(1))));
      now -= 1;
      return new Blob([ref.id]);
    },
  });
  assert.equal(most, 4);
  assert.deepEqual(manifest.media.map((m) => m.mediaId), ids);
  assert.deepEqual(said, []);
});

test('one that does not fit is never read ahead, and a smaller one after it still goes (KAL-1055)', async () => {
  const mb = (n) => n * 1024 * 1024;
  const markers = { a: { id: 'a', name: 'C1', pageNumber: 1, bounds, note: { media: [photo('one', { size: mb(100) }), photo('two', { size: mb(30) }), photo('long', { size: mb(20) }), photo('last', { size: mb(5) })] } } };
  const { packMedia } = await import('../src/suite/jobMedia.js');
  const asked = [];
  const packed = await packMedia({
    zip: { file() {} }, room: mb(140),
    media: markers.a.note.media.map((ref) => ({ mediaId: ref.id, kind: 'photo', file: ref.id, ref })),
    read: async (ref) => { asked.push(ref.id); return { size: ref.size, arrayBuffer: async () => null }; },
  });
  assert.deepEqual(asked, ['one', 'two', 'last']);
  assert.deepEqual(packed.packed.map((m) => m.mediaId), ['one', 'two', 'last']);
  assert.equal(packed.left, '1 photo or video did not fit in one send, so it was left out.');
});
