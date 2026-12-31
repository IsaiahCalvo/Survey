// #2457 (photos part): a project photo added with no signal toasted
// "Survey could not add a photo. Failed to fetch" and was gone. It now waits
// on the device in the media upload queue, shows at once as "Waiting to
// upload", and uploads once, with its own id, when the signal is back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  _resetProjectPhotosOfflineForTests,
  deleteWaitingProjectPhotos,
  flushWaitingProjectPhotos,
  isWaitingPhotoDeleted,
  isNoSignalError,
  listWaitingProjectPhotos,
  mergeWaitingPhotos,
  onWaitingPhotoUploaded,
  photoQueueId,
  queueProjectPhoto,
  removeWaitingProjectPhoto,
  sendProjectPhoto,
} from '../src/projectPhotos/projectPhotosOffline.js';
import {
  _resetSurveyMediaQueueForTests,
  listQueuedSurveyMedia,
  queueSurveyMediaUpload,
} from '../src/services/surveyMediaUploadQueue.js';

const PROJECT = 'aaaaaaaa-0000-4000-8000-000000000001';
const ITEM = 'cccccccc-0000-4000-8000-000000000003';
const newPhotoId = () => globalThis.crypto.randomUUID();
const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], { type: 'image/jpeg' });
const fetchFail = () => ({ message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' });

// A fake Supabase client: storage files and two tables, with a switch for
// "no signal" and a record of every request.
function fakeServer() {
  const s = {
    online: true,
    files: new Map(),
    photos: new Map(),
    links: [],
    calls: [],
    loseNextInsertAnswer: false,
    refuseLink: null,
  };
  s.client = {
    storage: {
      from: () => ({
        upload: async (path, blob) => {
          s.calls.push(['upload', path]);
          if (!s.online) return { error: { name: 'StorageUnknownError', message: 'Failed to fetch' } };
          if (s.files.has(path)) return { error: { statusCode: '409', message: 'The resource already exists' } };
          s.files.set(path, blob);
          return { data: { path } };
        },
        remove: async (paths) => {
          s.calls.push(['remove', ...paths]);
          for (const p of paths) s.files.delete(p);
          return { data: [] };
        },
      }),
    },
    from: (table) => ({
      insert: (row) => {
        const run = async () => {
          s.calls.push(['insert', table, row.id || row.photo_id]);
          if (!s.online) return { error: fetchFail() };
          if (table === 'project_photo_links') {
            if (s.refuseLink) return { error: s.refuseLink };
            if (s.links.some((l) => l.photo_id === row.photo_id && l.item_id === row.item_id)) return { error: { code: '23505', message: 'duplicate key' } };
            s.links.push(row);
            return { error: null };
          }
          if (s.photos.has(row.id)) return { error: { code: '23505', message: 'duplicate key value' } };
          const saved = { ...row, uploaded_by: 'u1', created_at: '2026-12-12T12:00:00Z', marked_path: null };
          s.photos.set(row.id, saved);
          if (s.loseNextInsertAnswer) { s.loseNextInsertAnswer = false; return { error: fetchFail() }; }
          return { data: saved, error: null };
        };
        const p = run();
        return { then: (a, b) => p.then(a, b), select: () => ({ single: () => p }) };
      },
      delete: () => {
        const drop = (ids) => {
          s.calls.push(['delete', table, ...ids]);
          if (!s.online) return { error: fetchFail() };
          const data = ids.filter((id) => s.photos.has(id)).map((id) => ({ id, path: s.photos.get(id).path }));
          for (const id of ids) s.photos.delete(id);
          s.links = s.links.filter((l) => !ids.includes(l.photo_id));
          return { data, error: null };
        };
        return {
          eq: async (_col, id) => drop([id]),
          in: (_col, ids) => ({ select: async () => drop(ids) }),
        };
      },
      select: () => ({
        eq: (_col, id) => ({
          single: async () => {
            s.calls.push(['select', table, id]);
            if (!s.online) return { error: fetchFail() };
            return s.photos.has(id) ? { data: s.photos.get(id), error: null } : { error: { code: 'PGRST116', message: 'no rows' } };
          },
        }),
      }),
    }),
  };
  return s;
}

test('only a lost signal keeps a photo; a server refusal does not', () => {
  assert.equal(isNoSignalError(fetchFail(), { online: true }), true);
  assert.equal(isNoSignalError({ message: 'Load failed' }, { online: true }), true);
  assert.equal(isNoSignalError({ message: 'anything' }, { online: false }), true);
  assert.equal(isNoSignalError({ code: '42501', message: 'row-level security' }, { online: true }), false);
  assert.equal(isNoSignalError({ code: 'PGRST301', message: 'JWT expired' }, { online: true }), false);
  assert.equal(isNoSignalError({ statusCode: '413', message: 'Payload too large' }, { online: true }), false);
  assert.equal(isNoSignalError(null), false);
  assert.equal(isNoSignalError({ statusCode: '500', message: 'Internal Server Error' }, { online: true }), true, 'our server is down: the photo waits');
  assert.equal(isNoSignalError({ statusCode: '500', message: 'Storage quota exceeded: this save needs 2 bytes' }, { online: true }), false);
});

test('a photo our server could not take keeps its stored file and waits (KAL-1018)', async () => {
  const removed = [];
  const client = {
    storage: { from: () => ({ upload: async () => ({ data: {}, error: null }), remove: async (paths) => { removed.push(...paths); return { error: null }; } }) },
    from: () => ({ insert: () => ({ select: () => ({ single: async () => ({ data: null, status: 503, error: { message: 'Service Unavailable' } }) }) }) }),
  };
  const sent = await sendProjectPhoto(client, { projectId: PROJECT, photoId: newPhotoId(), blob: jpeg(), mime: 'image/jpeg', width: 4, height: 3 });
  assert.equal(sent.noSignal, true);
  assert.deepEqual(removed, [], 'the file stays for the retry');
});

test('a photo added with no signal waits on the device and uploads once on reconnect, linked to its item', async () => {
  _resetSurveyMediaQueueForTests();
  _resetProjectPhotosOfflineForTests();
  const server = fakeServer();
  server.online = false;
  const photoId = newPhotoId();

  const first = await sendProjectPhoto(server.client, { projectId: PROJECT, photoId, blob: jpeg(), mime: 'image/jpeg', width: 4, height: 3 });
  assert.equal(first.noSignal, true, 'Failed to fetch is a lost signal');

  const row = await queueProjectPhoto({ projectId: PROJECT, photoId, itemId: ITEM, blob: jpeg(), mime: 'image/jpeg', width: 4, height: 3, uploadedBy: 'u1' });
  assert.equal(row.id, photoId, 'the waiting photo keeps its own id');
  assert.equal(row.pending, true);
  assert.equal(row.pendingItemId, ITEM);
  assert.equal(row.uploaded_by, 'u1');
  assert.ok(row._blob, 'the blob is on hand to show at once');

  // It sits in the shared media queue under the project's own key, apart
  // from any document's marker media.
  const waiting = await listWaitingProjectPhotos(PROJECT);
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].documentId, photoQueueId(PROJECT));
  assert.deepEqual(waiting[0].meta, { mime: 'image/jpeg', width: 4, height: 3, uploadedBy: 'u1' });
  assert.equal((await listQueuedSurveyMedia(PROJECT)).length, 0, 'not mixed into a document id');

  // Still offline: nothing is lost, nothing is sent.
  await flushWaitingProjectPhotos(PROJECT, { client: server.client, onDropped: () => assert.fail('not dropped offline') });
  assert.equal((await listWaitingProjectPhotos(PROJECT)).length, 1);
  assert.equal(server.photos.size, 0);

  // Back online: two flushes at once share one run, one row, one link.
  server.online = true;
  const uploaded = [];
  const off = onWaitingPhotoUploaded((projectId, saved, itemId, blob) => uploaded.push([projectId, saved.id, itemId, Boolean(blob)]));
  await Promise.all([
    flushWaitingProjectPhotos(PROJECT, { client: server.client }),
    flushWaitingProjectPhotos(PROJECT, { client: server.client }),
  ]);
  off();
  assert.equal(server.photos.size, 1);
  assert.ok(server.photos.has(photoId), 'the row has the id made on the device');
  assert.deepEqual(server.photos.get(photoId).width, 4);
  assert.equal(server.files.size, 1);
  assert.deepEqual(server.links.map((l) => [l.photo_id, l.item_id]), [[photoId, ITEM]]);
  assert.deepEqual(uploaded, [[PROJECT, photoId, ITEM, true]]);
  assert.equal((await listWaitingProjectPhotos(PROJECT)).length, 0);
});

test('a retry whose first answer was lost finds its own file and row: no second copy', async () => {
  _resetSurveyMediaQueueForTests();
  _resetProjectPhotosOfflineForTests();
  const server = fakeServer();
  const photoId = newPhotoId();
  server.loseNextInsertAnswer = true;

  const first = await sendProjectPhoto(server.client, { projectId: PROJECT, photoId, blob: jpeg(), mime: 'image/jpeg' });
  assert.equal(first.noSignal, true);
  assert.ok(!server.calls.some(([op]) => op === 'remove'), 'a file kept for the retry is not deleted');
  await queueProjectPhoto({ projectId: PROJECT, photoId, blob: jpeg(), mime: 'image/jpeg' });

  await flushWaitingProjectPhotos(PROJECT, { client: server.client, onDropped: () => assert.fail('the earlier copy is its own') });
  assert.equal(server.photos.size, 1);
  assert.equal(server.files.size, 1);
  assert.equal((await listWaitingProjectPhotos(PROJECT)).length, 0);
});

test('a photo the server refuses is dropped and reported; its file is not left behind', async () => {
  _resetSurveyMediaQueueForTests();
  _resetProjectPhotosOfflineForTests();
  const server = fakeServer();
  const photoId = newPhotoId();
  await queueProjectPhoto({ projectId: PROJECT, photoId, blob: jpeg(), mime: 'image/jpeg' });
  const realFrom = server.client.from;
  server.client.from = (table) => (table === 'project_photos'
    ? { insert: () => ({ select: () => ({ single: async () => ({ error: { code: 'P0001', message: 'photo limit reached' } }) }) }) }
    : realFrom(table));
  const dropped = [];
  await flushWaitingProjectPhotos(PROJECT, { client: server.client, onDropped: (item, err) => dropped.push([item.mediaId, err.message]) });
  assert.deepEqual(dropped, [[photoId, 'photo limit reached']]);
  assert.equal(server.files.size, 0, 'the stored file is removed with the refused row');
  assert.equal((await listWaitingProjectPhotos(PROJECT)).length, 0);
});

test('a refused link waits a few tries (its item may still be on its way), then the photo is kept without it', async () => {
  _resetSurveyMediaQueueForTests();
  _resetProjectPhotosOfflineForTests();
  const server = fakeServer();
  const photoId = newPhotoId();
  await queueProjectPhoto({ projectId: PROJECT, photoId, itemId: ITEM, blob: jpeg(), mime: 'image/jpeg' });
  server.refuseLink = { code: '23514', message: 'photo and item are not in the same project' };
  const linkDropped = [];
  const onLinkDropped = (item) => linkDropped.push(item.mediaId);

  const r1 = await flushWaitingProjectPhotos(PROJECT, { client: server.client, onLinkDropped });
  assert.equal(r1.attachmentPending, true);
  assert.equal((await listWaitingProjectPhotos(PROJECT)).length, 1, 'still waiting after one refusal');
  await flushWaitingProjectPhotos(PROJECT, { client: server.client, onLinkDropped });
  assert.equal((await listWaitingProjectPhotos(PROJECT)).length, 1);
  await flushWaitingProjectPhotos(PROJECT, { client: server.client, onLinkDropped });
  assert.deepEqual(linkDropped, [photoId]);
  assert.equal((await listWaitingProjectPhotos(PROJECT)).length, 0);
  assert.equal(server.photos.size, 1, 'the photo itself is saved, once');
  assert.equal(server.files.size, 1);
});

test('a waiting photo deleted before it uploads never reaches the server', async () => {
  _resetSurveyMediaQueueForTests();
  const keep = newPhotoId();
  const drop = newPhotoId();
  await queueProjectPhoto({ projectId: PROJECT, photoId: keep, blob: jpeg(), mime: 'image/jpeg' });
  await queueProjectPhoto({ projectId: PROJECT, photoId: drop, blob: jpeg(), mime: 'image/jpeg' });
  await removeWaitingProjectPhoto(PROJECT, drop);
  assert.deepEqual((await listWaitingProjectPhotos(PROJECT)).map((i) => i.mediaId), [keep]);
});

test('waiting photos show beside the server list, once', () => {
  const server = [{ id: 'a' }, { id: 'b' }];
  const waiting = [{ id: 'b', pending: true }, { id: 'c', pending: true }];
  const merged = mergeWaitingPhotos(server, waiting);
  assert.deepEqual(merged.map((p) => p.id), ['b', 'c', 'a']);
  assert.equal(merged[0].pending, true, 'a photo still queued shows as waiting until the queue lets go');
  assert.deepEqual(mergeWaitingPhotos(server, []).map((p) => p.id), ['a', 'b']);
});

test('the media queue keeps a given id and meta, and hands meta back to the upload', async () => {
  _resetSurveyMediaQueueForTests();
  const id = newPhotoId();
  const item = await queueSurveyMediaUpload({ documentId: 'doc', markerId: 'm', file: jpeg(), kind: 'photo', mediaId: id, meta: { a: 1 } });
  assert.equal(item.mediaId, id);
  assert.deepEqual(item.meta, { a: 1 });
  const plain = await queueSurveyMediaUpload({ documentId: 'doc', markerId: 'm', file: jpeg(), kind: 'photo' });
  assert.ok(plain.mediaId && plain.mediaId !== id, 'marker media still get a fresh id');
  assert.equal(plain.meta, null);
});

test('the Photos screens show a waiting photo and keep it on the device', () => {
  const panel = readFileSync(new URL('../src/projectPhotos/ProjectPhotosPanel.jsx', import.meta.url), 'utf8');
  const data = readFileSync(new URL('../src/projectPhotos/projectPhotosData.js', import.meta.url), 'utf8');
  assert.match(panel, /Waiting to upload/);
  assert.match(panel, /data-photo-waiting/);
  assert.match(panel, /else if \(res\.queued\) \{ waiting \+= 1;/);
  assert.match(panel, /!already\.has\(p\.id\) && !p\.pending/, 'a waiting photo cannot be linked from the gallery yet');
  assert.match(data, /holdProjectPhotoWhileSending\(/);
  assert.match(data, /window\.addEventListener\('online', onOnline\)/);
});

test('a waiting photo deleted while its upload is under way is taken back off the server, quietly', async () => {
  _resetSurveyMediaQueueForTests();
  _resetProjectPhotosOfflineForTests();
  const server = fakeServer();
  const photoId = newPhotoId();
  await queueProjectPhoto({ projectId: PROJECT, photoId, itemId: ITEM, blob: jpeg(), mime: 'image/jpeg' });
  // The person deletes it the moment the upload starts.
  const realFrom = server.client.storage.from;
  server.client.storage.from = (bucket) => {
    const b = realFrom(bucket);
    return {
      ...b,
      upload: async (...args) => {
        await deleteWaitingProjectPhotos(null, PROJECT, [photoId]);
        return b.upload(...args);
      },
    };
  };
  const uploaded = [];
  const off = onWaitingPhotoUploaded((_p, row) => uploaded.push(row.id));
  await flushWaitingProjectPhotos(PROJECT, { client: server.client, onDropped: () => assert.fail('a delete is not an upload failure') });
  off();
  assert.equal(isWaitingPhotoDeleted(photoId), true);
  assert.deepEqual(uploaded, [], 'never shown as uploaded');
  assert.equal(server.photos.size, 0, 'the row is gone again');
  assert.equal(server.files.size, 0, 'the file is gone again');
  assert.deepEqual(server.links, []);
  assert.equal((await listWaitingProjectPhotos(PROJECT)).length, 0);
});

test('deleting a waiting photo that reached the server a moment ago deletes it there too', async () => {
  _resetSurveyMediaQueueForTests();
  _resetProjectPhotosOfflineForTests();
  const server = fakeServer();
  const photoId = newPhotoId();
  await sendProjectPhoto(server.client, { projectId: PROJECT, photoId, blob: jpeg(), mime: 'image/jpeg' });
  await queueProjectPhoto({ projectId: PROJECT, photoId, blob: jpeg(), mime: 'image/jpeg' });
  await deleteWaitingProjectPhotos(server.client, PROJECT, [photoId]);
  assert.equal(server.photos.size, 0);
  assert.equal(server.files.size, 0);
  assert.equal((await listWaitingProjectPhotos(PROJECT)).length, 0);
});

test('a row the server will not delete keeps its file', async () => {
  _resetSurveyMediaQueueForTests();
  _resetProjectPhotosOfflineForTests();
  const server = fakeServer();
  const photoId = newPhotoId();
  await queueProjectPhoto({ projectId: PROJECT, photoId, blob: jpeg(), mime: 'image/jpeg' });
  const realStorage = server.client.storage.from;
  server.client.storage.from = (bucket) => {
    const b = realStorage(bucket);
    return { ...b, upload: async (...args) => { await deleteWaitingProjectPhotos(null, PROJECT, [photoId]); return b.upload(...args); } };
  };
  const realFrom = server.client.from;
  server.client.from = (table) => ({ ...realFrom(table), delete: () => ({ eq: async () => ({ error: { code: '42501', message: 'not allowed' } }) }) });
  await flushWaitingProjectPhotos(PROJECT, { client: server.client });
  assert.equal(server.photos.size, 1, 'the row stays');
  assert.equal(server.files.size, 1, 'and so does its file');
  assert.ok(!server.calls.some(([op]) => op === 'remove'));
});


test('a queued photo already on the server that the delete cannot reach stays, shown again as a normal photo', async () => {
  _resetSurveyMediaQueueForTests();
  _resetProjectPhotosOfflineForTests();
  const server = fakeServer();
  const photoId = newPhotoId();
  await sendProjectPhoto(server.client, { projectId: PROJECT, photoId, blob: jpeg(), mime: 'image/jpeg' });
  await queueProjectPhoto({ projectId: PROJECT, photoId, blob: jpeg(), mime: 'image/jpeg' });
  server.online = false;
  const { kept } = await deleteWaitingProjectPhotos(server.client, PROJECT, [photoId], { onServer: [photoId] });
  assert.deepEqual(kept, [photoId], 'the delete reports it did not go through');
  assert.equal(isWaitingPhotoDeleted(photoId), false, 'so it is not hidden as deleted');
  assert.equal(server.photos.size, 1, 'its row is still on the server');
  server.online = true;
  const again = await deleteWaitingProjectPhotos(server.client, PROJECT, [photoId], { onServer: [photoId] });
  assert.deepEqual(again.kept, []);
  assert.equal(server.photos.size, 0);
});

test('a queued photo never seen on the server is gone from the device even with no signal', async () => {
  _resetSurveyMediaQueueForTests();
  _resetProjectPhotosOfflineForTests();
  const server = fakeServer();
  const photoId = newPhotoId();
  await queueProjectPhoto({ projectId: PROJECT, photoId, blob: jpeg(), mime: 'image/jpeg' });
  server.online = false;
  const { kept } = await deleteWaitingProjectPhotos(server.client, PROJECT, [photoId], { onServer: [] });
  assert.deepEqual(kept, []);
  assert.equal(isWaitingPhotoDeleted(photoId), true);
  assert.equal((await listWaitingProjectPhotos(PROJECT)).length, 0);
});

test('a queued photo whose row is on the server takes the server uploader when the device had none', () => {
  const merged = mergeWaitingPhotos([{ id: 'p', uploaded_by: 'u1' }], [{ id: 'p', pending: true, uploaded_by: null }]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].pending, true);
  assert.equal(merged[0].uploaded_by, 'u1');
  const own = mergeWaitingPhotos([{ id: 'p', uploaded_by: 'u1' }], [{ id: 'p', pending: true, uploaded_by: 'u2' }]);
  assert.equal(own[0].uploaded_by, 'u2', 'a known uploader is kept');
});
