// KAL-1055: a photo, video or voice note the walk moved or deleted after it was sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDeviceMedia, withoutLeftMedia } from '../src/suite/deviceMedia.js';
import { mayBringMedia } from '../src/suite/walkthruHandoff.js';
import { walkMediaSaid } from '../src/suite/handoffPhotos.js';
import { jobMediaSaid } from '../src/suite/jobPackage.js';
import { arrivalWords } from '../src/suite/suiteArrival.js';
import { exportSurveyJob } from '../src/suite/surveyJobExport.js';
import { openJobFile } from '../src/suite/jobPackage.js';
import { suiteFieldsFromRowData } from '../src/survey/suiteMarkerFields.js';

/** Sends that follow each other: `has` is what the walk has on each device now. */
const walker = (markers) => async (has, { out = [], jobId = 'walk' } = {}) => {
  const ids = Object.values(has).flat();
  const manifest = {
    items: Object.entries(has).map(([suiteId, mediaIds]) => ({ suiteId, mediaIds })),
    media: ids.map((mediaId) => ({ mediaId, kind: 'photo', file: `media/${mediaId}.jpg` })),
    ...(out ? { mediaLeftOut: out } : {}),
  };
  const photos = Object.entries(has).flatMap(([suiteId, keys]) => keys.map((key) => ({ key, file: `media/${key}.jpg`, suiteId })));
  const media = await openDeviceMedia({
    jobId, photos, said: jobMediaSaid(manifest), read: async () => new Blob(['x']),
    upload: async ({ mediaId }) => ({ id: mediaId, kind: 'photo', bucket: 'survey-media', path: mediaId }),
  });
  await media.attach({ documentId: 'doc', markers });
  return media.off;
};
const on = (marker) => (marker.note?.media || []).map((item) => item.sourceId || item.id);
const two = () => ({ a: { id: 'a', name: 'Camera 1', suiteId: 'd1' }, b: { id: 'b', name: 'Camera 2', suiteId: 'd2' } });

test('a photo the walk moved is on its new device only, and one it deleted is gone', async () => {
  const markers = two();
  const send = walker(markers);
  await send({ d1: ['p1', 'p2'], d2: [] });
  assert.deepEqual(await send({ d1: [], d2: ['p1'] }), [{ name: 'Camera 1', kind: 'photo' }, { name: 'Camera 1', kind: 'photo' }]);
  assert.deepEqual([on(markers.a), on(markers.b)], [[], ['p1']]);
  // And back again.
  await send({ d1: ['p1'], d2: [] });
  assert.deepEqual([on(markers.a), on(markers.b)], [['p1'], []]);
});

test('one that only did not fit in the file stays, and so does any when the file does not say', async () => {
  const markers = two();
  const send = walker(markers);
  await send({ d1: ['p1', 'p2'], d2: [] });
  await send({ d1: ['p1'], d2: [] }, { out: ['p2'] });
  assert.deepEqual(on(markers.a), ['p1', 'p2']);
  await send({ d1: ['p1'], d2: [] }, { out: null });
  assert.deepEqual(on(markers.a), ['p1', 'p2']);
  // The next whole file knows it is gone.
  await send({ d1: ['p1'], d2: [] });
  assert.deepEqual(on(markers.a), ['p1']);
});

test('the crew’s own photo and one given to a checklist step stay; one the crew took off stays off', async () => {
  const markers = two();
  const send = walker(markers);
  await send({ d1: ['p1', 'p2', 'p3'], d2: [] });
  const media = markers.a.note.media.filter((item) => item.sourceId !== 'p3');
  media.find((item) => item.sourceId === 'p1').lineId = 'step';
  media.push({ id: 'crew', kind: 'photo', bucket: 'survey-media', path: 'crew' });
  markers.a = { ...markers.a, note: { ...markers.a.note, media } };
  await send({ d1: ['p3'], d2: [] });
  assert.deepEqual(on(markers.a), ['p1', 'crew']);
});

test('a photo the crew moved to another device stays there when the same job comes again', async () => {
  const markers = two();
  const send = walker(markers);
  await send({ d1: ['p1'], d2: [] }, { jobId: 'plot' });
  markers.b = { ...markers.b, note: { media: markers.a.note.media } };
  markers.a = { ...markers.a, note: { media: [] } };
  await send({ d1: ['p1'], d2: [] }, { jobId: 'plot' });
  assert.deepEqual([on(markers.a), on(markers.b)], [[], ['p1']]);
});

test('the crew’s own photo that went to Plot and was deleted since does not come back with the job', async () => {
  const markers = two();
  const media = await openDeviceMedia({
    jobId: 'plot', photos: [{ key: 'crew', file: 'media/crew.jpg', suiteId: 'd1' }], read: async () => new Blob(['x']),
    said: jobMediaSaid({ items: [{ suiteId: 'd1', mediaIds: ['crew'] }], media: [{ mediaId: 'crew', kind: 'photo', file: 'media/crew.jpg' }], mediaLeftOut: [] }),
    upload: async ({ mediaId }) => ({ id: mediaId, kind: 'photo', bucket: 'survey-media', path: mediaId }),
  });
  await media.attach({ documentId: 'doc', markers, wentToPlot: { d1: { on: { crew: 'one' } } } });
  assert.deepEqual(on(markers.a), []);
  // Survey remembers that Plot still has it, to say it is gone.
  assert.deepEqual([markers.a.suiteWalkBaseline.media, markers.a.suiteWalkBaseline.mediaFrom], [['crew'], { plot: ['crew'] }]);
});

test('an older job sent after the walk brings back nothing the walk took off', async () => {
  const markers = two();
  const send = walker(markers);
  await send({ d1: ['p1'], d2: [] }, { jobId: 'plot' });
  await send({ d1: ['p1'], d2: [] });
  await send({ d1: [], d2: [] });
  await send({ d1: ['p1'], d2: [] }, { jobId: 'plot' });
  assert.deepEqual(on(markers.a), []);
  assert.equal(mayBringMedia(markers.a.suiteWalkBaseline, 'p1', 'plot'), false);
  assert.equal(mayBringMedia(markers.a.suiteWalkBaseline, 'p1', 'walk'), true);
});

test('a device from before the lists were kept loses only one that is on another device now', () => {
  const marker = { note: { media: [{ id: '1', sourceId: 'p1' }, { id: '2', sourceId: 'p2' }] }, suiteWalkBaseline: { media: ['p1', 'p2'] } };
  const left = withoutLeftMedia(marker, [], { all: new Set(['p1']), out: new Set() }, 'walk');
  assert.deepEqual(on(left.marker), ['p2']);
});

test('what each sender had on a device is saved with it', () => {
  const kept = { media: ['p1'], mediaFrom: { walk: ['p1'] }, mediaOff: { p2: 'walk' } };
  const { suiteWalkBaseline } = suiteFieldsFromRowData({ suiteId: 'd1', suiteWalkBaseline: { ...kept, mediaOff: { ...kept.mediaOff, bad: 3 } } });
  assert.deepEqual(suiteWalkBaseline, kept);
});

test('a walk read straight from the database says the same as its job file', () => {
  const walk = {
    mediaRead: true,
    floors: [{ nodes: [{ id: 'n1', suite_device_id: 'd1', node_type_id: 't' }, { id: 'n2', suite_device_id: 'd2', node_type_id: 't' }] }],
    mediaAssets: [{ id: 'p1', kind: 'photo', node_id: 'n1', storage_path: 'u/w/p1.jpg' }],
  };
  const said = walkMediaSaid(walk);
  assert.deepEqual([said.devices.get('d1').map(({ key }) => key), said.devices.get('d2')], [['p1'], []]);
  assert.deepEqual([[...said.all], [...said.out]], [['p1'], []]);
  // A list that could not be read says nothing is gone.
  assert.equal(walkMediaSaid({ ...walk, mediaRead: false }).out, null);
});

test('the words name what came off, and the device', () => {
  const { text } = arrivalWords({ documents: [], mediaOff: [{ name: 'Camera 1', kind: 'photo' }, { name: 'Camera 1', kind: 'audio' }] });
  assert.match(text, /1 photo and 1 voice note came off Camera 1/);
});

test('Survey’s own job file says which photos it could not take', async () => {
  const media = ['here', 'lost'].map((id) => ({ id, kind: 'photo', bucket: 'survey-media', path: id }));
  const blob = await exportSurveyJob({
    project: { id: 'p', name: 'Job' }, documents: [{ id: 'd', name: 'Plan.pdf' }],
    pageSizes: async () => (index) => (index === 1 ? { width: 100, height: 100 } : null), categoryOf: () => ({ categoryName: 'Camera' }),
    readDocument: async () => ({ pdf: new Blob(['PDF']), annotationsByPage: {}, markers: { m: { id: 'm', name: 'C-1', pageNumber: 1, bounds: { x: 1, y: 1, width: 9, height: 9 }, note: { text: '', media } } } }),
    readMedia: async ({ path }) => (path === 'here' ? new Blob(['x']) : null),
  });
  const { manifest } = await openJobFile(await blob.arrayBuffer());
  assert.deepEqual([manifest.media.map(({ mediaId }) => mediaId), manifest.mediaLeftOut], [['here'], ['lost']]);
});
