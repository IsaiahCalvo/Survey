/* Project photos added with no signal (#2457) stay on this device and upload
   when the signal is back (every app works offline and syncs later). Before
   this an add with no signal toasted "Survey could not add a photo. Failed to
   fetch" and the photo was gone.

   The photo waits in the same IndexedDB queue as Survey Marker media
   (services/surveyMediaUploadQueue.js), under its own documentId
   ("project-photos:<project>"), with the photo's id as the queue's mediaId and
   the Issue or Task it was added from as the queue's markerId. The id is made
   on the device, so a retry whose first answer was lost finds its own file and
   row instead of making a second copy.

   No React and no Supabase import: the client is passed in, so
   tests/projectPhotosOffline.test.mjs drives this file with a fake server. */
import {
  flushSurveyMediaUploads, holdSurveyMediaWhileSending, listQueuedSurveyMedia, queueSurveyMediaUpload, removeQueuedSurveyMedia,
} from '../services/surveyMediaUploadQueue.js';
import { PROJECT_PHOTOS_BUCKET, photoPath } from './projectPhotos.js';

export const PHOTO_COLUMNS = 'id, project_id, path, marked_path, width, height, bytes, caption, uploaded_by, created_at, marked_by, marked_at';
export const PROJECT_PHOTO_KIND = 'project-photo';
export const PENDING_PATH_PREFIX = 'pending:';

export const photoQueueId = (projectId) => `project-photos:${String(projectId || '').toLowerCase()}`;

export function deviceOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

// Our server is down: nothing is wrong with the photo. A full plan is not that.
const isServerFault = (error) => [error.statusCode, error.status].some((n) => Number(n) >= 500)
  && !/quota exceeded/i.test(String(error.message || ''));

/**
 * True when a request failed for want of a signal or because our server is
 * down, so the photo should wait on the device. Any other server answer (a
 * database code, a 4xx) would come back the same later.
 */
export function isNoSignalError(error, { online = deviceOnline() } = {}) {
  if (!error) return false;
  if (online === false) return true;
  if (isServerFault(error)) return true;
  const code = String(error.code || '');
  if (/^(PGRST\d+|[0-9A-Z]{5})$/.test(code)) return false;
  const status = Number(error.status ?? error.statusCode);
  if (status >= 400 && status < 500) return false;
  return /failed to fetch|fetch failed|networkerror|network request failed|load failed|network error|internet connection|err_internet|timed? ?out|aborted/i
    .test(String(error.message || error));
}

const alreadyStored = (error) => String(error?.statusCode ?? error?.status ?? '') === '409'
  || /already exists|duplicate/i.test(String(error?.message || ''));

/**
 * Stores the file and adds its row. With `again` (a queued photo's retry) a
 * file or row the first try already made counts as done.
 * Returns { row } or { error, noSignal }.
 */
export async function sendProjectPhoto(client, { projectId, photoId, blob, mime, width = null, height = null, caption = '', again = false }) {
  const path = photoPath(projectId, photoId, mime);
  if (!path) return { error: 'This photo could not be read on this device. Try a JPEG or PNG.', noSignal: false };
  let up;
  try {
    up = await client.storage.from(PROJECT_PHOTOS_BUCKET).upload(path, blob, { contentType: mime, upsert: false });
  } catch (error) {
    up = { error };
  }
  if (up?.error && !(again && alreadyStored(up.error))) {
    return { error: up.error.message || 'upload failed', noSignal: isNoSignalError(up.error) };
  }
  let ins;
  try {
    ins = await client.from('project_photos')
      .insert({ id: photoId, project_id: projectId, path, width: width || null, height: height || null, bytes: blob?.size ?? null, ...(caption ? { caption } : {}) })
      .select(PHOTO_COLUMNS).single();
  } catch (error) {
    ins = { error };
  }
  if (ins?.error && again && String(ins.error.code) === '23505') {
    // The first try's row is there; its answer was lost.
    try {
      ins = await client.from('project_photos').select(PHOTO_COLUMNS).eq('id', photoId).single();
    } catch (error) {
      ins = { error };
    }
  }
  if (ins?.error) {
    const noSignal = isNoSignalError({ ...ins.error, message: ins.error.message, status: ins.status ?? ins.error.status });
    // A refusal leaves no file behind. With no signal the file stays for the retry.
    if (!noSignal) await Promise.resolve(client.storage.from(PROJECT_PHOTOS_BUCKET).remove([path])).catch(() => {});
    return { error: ins.error.message || 'save failed', noSignal };
  }
  return { row: ins.data };
}

/** Links a photo to an Issue or Task. A link already there counts as done. */
export async function linkProjectPhoto(client, { projectId, photoId, itemId }) {
  let res;
  try {
    res = await client.from('project_photo_links').insert({ photo_id: photoId, item_id: itemId, project_id: projectId });
  } catch (error) {
    res = { error };
  }
  if (!res?.error || String(res.error.code) === '23505') return { error: null };
  return { error: res.error.message || 'link failed', noSignal: isNoSignalError({ ...res.error, message: res.error.message, status: res.status ?? res.error.status }) };
}

/** Keeps a prepared photo on the device. Returns its waiting row. */
export async function queueProjectPhoto(photo) {
  return pendingPhotoRow(photo.projectId, { ...await queueSurveyMediaUpload(queueArgs(photo)), blob: photo.blob });
}

const queueArgs = ({ projectId, photoId, itemId = null, blob, mime, width = null, height = null, uploadedBy = null }) => ({
  documentId: photoQueueId(projectId),
  markerId: itemId || null,
  file: blob,
  kind: PROJECT_PHOTO_KIND,
  mediaId: photoId,
  meta: { mime, width: width || null, height: height || null, uploadedBy: uploadedBy || null },
});

/**
 * Keeps a photo on the device while this page sends it, so closing the app in
 * the middle does not lose it (KAL-1053). sent() lets go of the copy; wait()
 * leaves it to wait for a signal and returns its waiting row.
 */
export function holdProjectPhotoWhileSending(photo) {
  const copy = holdSurveyMediaWhileSending(queueArgs(photo));
  return { sent: copy.sent, wait: async () => pendingPhotoRow(photo.projectId, { ...await copy.wait(), blob: photo.blob }) };
}

/** This project's photos waiting on the device, oldest first (with their blobs). */
export function listWaitingProjectPhotos(projectId) {
  return listQueuedSurveyMedia(photoQueueId(projectId));
}

// Waiting photos deleted on this device this session. A send already under
// way when the photo was deleted takes its row and file back off the server.
const cancelled = new Set();

/** True for a waiting photo deleted on this device (it may have reached the server a moment before). */
export const isWaitingPhotoDeleted = (photoId) => cancelled.has(photoId);

/** Drops a waiting photo (deleted before it ever uploaded). */
export async function removeWaitingProjectPhoto(projectId, photoId) {
  cancelled.add(photoId);
  for (const item of await listWaitingProjectPhotos(projectId)) {
    if (item.mediaId === photoId) await removeQueuedSurveyMedia(item);
  }
}

/** A waiting photo shaped like a project_photos row, so the screens can show it. */
export function pendingPhotoRow(projectId, item) {
  return {
    id: item.mediaId,
    project_id: projectId,
    path: `${PENDING_PATH_PREFIX}${item.key}`,
    marked_path: null,
    width: item.meta?.width || null,
    height: item.meta?.height || null,
    bytes: item.blob?.size ?? null,
    caption: null,
    uploaded_by: item.meta?.uploadedBy || null,
    created_at: new Date(item.createdAt || Date.now()).toISOString(),
    marked_by: null,
    marked_at: null,
    pending: true,
    pendingItemId: item.markerId || null,
    _blob: item.blob || null,
    _onlyHere: item.onDevice === false || item.stored === false,
  };
}

/**
 * Waiting rows first, then the server's. A photo in both (its row reached the
 * server, the queue has not let go of it yet) shows as waiting, so it is
 * handled as one thing until the queue is done with it.
 */
export function mergeWaitingPhotos(serverPhotos, waitingRows) {
  const waitingIds = new Set((waitingRows || []).map((p) => p.id));
  const serverById = new Map((serverPhotos || []).map((p) => [p.id, p]));
  // The device may not have known who was signed in when the photo was
  // queued; once its row is on the server, the server's uploader is right.
  const waiting = (waitingRows || []).map((w) => {
    const s = serverById.get(w.id);
    return s && !w.uploaded_by && s.uploaded_by ? { ...w, uploaded_by: s.uploaded_by } : w;
  });
  return [...waiting, ...(serverPhotos || []).filter((p) => !waitingIds.has(p.id))];
}

const uploadedListeners = new Set();
/** fn(projectId, row, itemId, blob) after a waiting photo reaches the server. */
export function onWaitingPhotoUploaded(fn) {
  uploadedListeners.add(fn);
  return () => uploadedListeners.delete(fn);
}

// A link the server keeps refusing (the Issue was deleted, or is still
// waiting to be sent itself) is tried a few times, then the photo is kept
// without it rather than blocking every photo behind it.
const LINK_TRIES = 3;
const linkFailures = new Map(); // photoId -> refusals this session

/**
 * Uploads this project's waiting photos, oldest first. Stops at a lost
 * signal. onDropped(item, error): the server refused the photo for good.
 * onLinkDropped(item, error): the photo is saved but its link was refused.
 */
export function flushWaitingProjectPhotos(projectId, { client, onDropped, onLinkDropped } = {}) {
  if (!projectId || !client) return Promise.resolve({ uploaded: 0 });
  const files = new Map();
  const queued = new Map();
  return flushSurveyMediaUploads(photoQueueId(projectId), {
    upload: async ({ file, mediaId, markerId, meta }) => {
      if (cancelled.has(mediaId)) throw Object.assign(new Error('deleted'), { code: 'cancelled' });
      const res = await sendProjectPhoto(client, {
        projectId,
        photoId: mediaId,
        blob: file,
        mime: meta?.mime || file?.type,
        width: meta?.width,
        height: meta?.height,
        again: true,
      });
      if (res.error) throw Object.assign(new Error(res.error), { code: res.noSignal ? 'network' : 'refused' });
      if (cancelled.has(mediaId)) {
        // Deleted while it was on its way: take it back off the server.
        await deleteSentPhoto(client, res.row);
        throw Object.assign(new Error('deleted'), { code: 'cancelled' });
      }
      files.set(mediaId, file);
      queued.set(mediaId, { mediaId, markerId, name: file?.name || '' });
      return res.row;
    },
    addRef: async (itemId, row) => {
      if (cancelled.has(row.id)) {
        // Deleted while it was being linked.
        await deleteSentPhoto(client, row);
        return true;
      }
      if (itemId) {
        const res = await linkProjectPhoto(client, { projectId, photoId: row.id, itemId });
        if (res.error) {
          if (res.noSignal) return false;
          const tries = (linkFailures.get(row.id) || 0) + 1;
          linkFailures.set(row.id, tries);
          if (tries < LINK_TRIES) return false;
          onLinkDropped?.(queued.get(row.id), new Error(res.error));
          itemId = null;
        }
      }
      linkFailures.delete(row.id);
      for (const fn of uploadedListeners) {
        try { fn(projectId, row, itemId || null, files.get(row.id) || null); } catch { /* a listener's own error stays its own */ }
      }
      return true;
    },
    onDropped: (item, error) => { if (error?.code !== 'cancelled') onDropped?.(item, error); },
  });
}

async function deleteSentPhoto(client, row) {
  try {
    const res = await client.from('project_photos').delete().eq('id', row.id);
    // The file goes only with its row, never leaving a row with no file.
    if (!res?.error && row.path) await client.storage.from(PROJECT_PHOTOS_BUCKET).remove([row.path]);
  } catch { /* the delete on screen already ran; a missed one shows again on the next list */ }
}

/**
 * Deletes waiting photos for good: off the device, and off the server too in
 * case one reached it a moment ago (a delete of a row that is not there is
 * harmless). Never throws.
 *
 * onServer: ids whose row this screen already saw on the server. If the
 * server delete does not take one of those (no signal, or refused), it is not
 * gone: it is handed back as `kept`, no longer marked deleted, so it shows
 * again as a normal photo and the delete can be tried again.
 */
export async function deleteWaitingProjectPhotos(client, projectId, photoIds, { onServer = [] } = {}) {
  const ids = (photoIds || []).filter(Boolean);
  for (const id of ids) await removeWaitingProjectPhoto(projectId, id);
  if (!ids.length || !client) return { kept: [] };
  const deleted = new Set();
  try {
    const { data, error } = await client.from('project_photos').delete().in('id', ids).select('id, path');
    if (!error) {
      for (const r of data || []) deleted.add(r.id);
      const files = (data || []).map((r) => r.path).filter(Boolean);
      if (files.length) await client.storage.from(PROJECT_PHOTOS_BUCKET).remove(files);
    }
  } catch { /* no signal: handled below */ }
  const kept = ids.filter((id) => onServer.includes(id) && !deleted.has(id));
  for (const id of kept) cancelled.delete(id);
  return { kept };
}

/** Tests only. */
export function _resetProjectPhotosOfflineForTests() {
  linkFailures.clear();
  cancelled.clear();
  uploadedListeners.clear();
}
