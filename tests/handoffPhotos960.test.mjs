// KAL-960: a hand-off's photos reach the Project's Photos tab (Grok 1218D:
// the node photo on P01 was in the job, the Photos tab said "No photos yet").
import assert from 'node:assert/strict';
import test from 'node:test';
import { jobPhotos, jobToWalk, jobLeftOut } from '../supabase/functions/_shared/suite/jobPackage.js';
import { addHandoffPhotos, stablePhotoId, walkPhotos } from '../src/suite/handoffPhotos.js';
import { isUuid } from '../src/projectPhotos/projectPhotos.js';

const manifest = {
  format: 'kalvoe.job',
  version: 1,
  job: { suiteJobId: 'job-1', name: 'Chain' },
  pages: [{ pageId: 'p1', file: 'pages/p1.pdf', title: 'Plan' }],
  items: [
    { suiteId: 'dev-cam', tag: 'CAM1', mediaIds: ['m1'], library: { categoryName: 'Camera' }, pageId: 'p1', position: { x: 0.5, y: 0.5 } },
    { suiteId: 'dev-door', tag: 'DOOR1', library: { categoryName: 'Door' }, pageId: 'p1', position: { x: 0.2, y: 0.2 } },
  ],
  media: [
    { mediaId: 'm1', kind: 'photo', file: 'media/item-6d31.jpg', suiteId: 'dev-cam' },
    { mediaId: 'm2', file: 'media/item-6d32.png', suiteId: 'dev-door' },
    { mediaId: 'm3', kind: 'video', file: 'media/item-6d33.mp4', suiteId: 'dev-cam' },
    { mediaId: 'm4', kind: 'photo', suiteId: 'dev-cam' },
    { mediaId: 'm5', kind: 'photo', file: '../secret.jpg' },
    { mediaId: 'm1', kind: 'photo', file: 'media/item-6d31.jpg' },
  ],
};

test('jobPhotos lists each photo with a file once, captioned with its Tag', () => {
  assert.deepEqual(jobPhotos(manifest), [
    { key: 'm1', file: 'media/item-6d31.jpg', caption: 'CAM1', suiteId: 'dev-cam' },
    { key: 'm2', file: 'media/item-6d32.png', caption: 'DOOR1', suiteId: 'dev-door' },
  ]);
  assert.deepEqual(jobPhotos({}), []);
});

test('the photos no longer count as left out; a video still does', () => {
  const walk = jobToWalk(manifest, []);
  assert.equal(walk.extras.photos, 2);
  // The video, the photo with no file and the one outside media/.
  assert.equal(walk.extras.media, 3);
  assert.equal(jobLeftOut(walk.extras), '3 media files');
});

test('walkPhotos takes the photos on Category nodes only', () => {
  const walk = {
    floors: [{ id: 'f1', nodes: [
      { id: 'n1', node_type_id: 'nt-cam', title: 'CAM1' },
      { id: 'n2', node_type_id: null, title: 'Note pin' },
    ] }],
    mediaAssets: [
      { id: 'a1', kind: 'photo', node_id: 'n1', storage_path: 'u/w/a1.jpg' },
      { id: 'a2', kind: 'photo', node_id: 'n2', storage_path: 'u/w/a2.jpg' },
      { id: 'a3', kind: 'audio', node_id: 'n1', storage_path: 'u/w/a3.m4a' },
      { id: 'a4', kind: 'photo', node_id: null, storage_path: 'u/w/a4.jpg' },
    ],
  };
  assert.deepEqual(walkPhotos(walk), [{ key: 'a1', file: 'u/w/a1.jpg', caption: 'CAM1', suiteId: 'n1' }]);
});

test('a photo keeps its id across sends, so a second send adds no copy', async () => {
  const a = await stablePhotoId('kalvoe-handoff-photo', 'proj-1', 'job-1', 'm1');
  const b = await stablePhotoId('kalvoe-handoff-photo', 'proj-1', 'job-1', 'm1');
  const other = await stablePhotoId('kalvoe-handoff-photo', 'proj-2', 'job-1', 'm1');
  assert.equal(a, b);
  assert.notEqual(a, other);
  assert.ok(isUuid(a));
  assert.equal(a[14], '8');
});

test('addHandoffPhotos stores each photo and counts the ones it could not', async () => {
  const sent = [];
  const result = await addHandoffPhotos({
    projectId: 'proj-1',
    jobId: 'job-1',
    photos: jobPhotos(manifest),
    read: async (file) => (file.endsWith('.png') ? null : new Blob(['x'], { type: 'image/jpeg' })),
    prepare: async (blob) => ({ blob, mime: 'image/jpeg', width: 10, height: 20 }),
    send: async (photo) => { sent.push(photo); return { row: { id: photo.photoId } }; },
  });
  assert.deepEqual(result, { added: 1, failed: 1 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].caption, 'CAM1');
  assert.equal(sent[0].photoId, await stablePhotoId('kalvoe-handoff-photo', 'proj-1', 'job-1', 'm1'));

  const failing = await addHandoffPhotos({
    projectId: 'proj-1', jobId: 'job-1', photos: jobPhotos(manifest),
    read: async () => new Blob(['x']),
    prepare: async () => { throw new Error('not a photo'); },
    send: async () => ({ row: {} }),
  });
  assert.deepEqual(failing, { added: 0, failed: 2 });
  assert.deepEqual(await addHandoffPhotos({ projectId: null, photos: jobPhotos(manifest) }), { added: 0, failed: 0 });
});
