// KAL-960: the browser half of handoffPhotos.js. Reads each photo, makes it
// ready the way the Photos tab's own Add photo does (no location data kept,
// longest side capped, JPEG/PNG/WebP), and stores it in the Project.
import { normalizeMediaMime, preparePhotoForUpload } from '../services/surveyMediaService';
import { PHOTO_MAX_BYTES, photoMimeAllowed } from '../projectPhotos/projectPhotos.js';
import { PHOTO_COLUMNS, sendProjectPhoto } from '../projectPhotos/projectPhotosOffline.js';
import { addHandoffPhotos, stablePhotoId } from './handoffPhotos.js';

const fileName = (path) => String(path || 'photo').replace(/^.*\//, '') || 'photo';

async function preparePhoto(blob, path) {
  const name = fileName(path);
  const mime0 = normalizeMediaMime(blob?.type, name);
  if (!String(mime0 || '').startsWith('image/')) throw new Error(`${name} is not a photo.`);
  const file = typeof File === 'function' ? new File([blob], name, { type: mime0 }) : blob;
  const ready = await preparePhotoForUpload(file, mime0);
  if (!photoMimeAllowed(ready.mime)) throw new Error(`${name} could not be read on this device.`);
  if (ready.blob.size > PHOTO_MAX_BYTES) throw new Error(`${name} is over 10 MB.`);
  return ready;
}

/** The rows of the photos earlier hand-offs brought: this job's, or the same photos through the walk or a Plot job. */
async function storedPhotos({ supabase, projectId, jobIds, photos }) {
  const keyOf = new Map();
  for (const photo of photos) {
    for (const jobId of jobIds) keyOf.set(await stablePhotoId('kalvoe-handoff-photo', projectId, jobId || '', photo.key), photo.key);
  }
  const ids = [...keyOf.keys()];
  const rows = new Map();
  for (let at = 0; at < ids.length; at += 100) {
    const { data, error } = await supabase.from('project_photos').select(PHOTO_COLUMNS).in('id', ids.slice(at, at + 100));
    if (error) throw error;
    for (const row of data || []) if (!rows.has(keyOf.get(row.id))) rows.set(keyOf.get(row.id), row);
  }
  return rows;
}

/**
 * read(path) -> Blob or null. onRow(photo, row): each photo now in the
 * Project. onStep({photo, photos}): which one it is on. Returns {added, failed}; never throws: a photo that fails never
 * stops the drawings and markers.
 */
export async function addPhotosToProject({ supabase, projectId, jobId, otherJobIds = [], photos, read, onRow = null, onStep = null }) {
  try {
    const rows = await storedPhotos({ supabase, projectId, jobIds: [...new Set([jobId, ...otherJobIds])], photos });
    return await addHandoffPhotos({
      stored: (photo) => rows.get(photo.key) || null,
      onRow,
      onStep,
      projectId,
      jobId,
      photos,
      read,
      prepare: preparePhoto,
      send: ({ photoId, blob, mime, width, height, caption }) => sendProjectPhoto(supabase, {
        projectId, photoId, blob, mime, width, height, caption, again: true,
      }),
    });
  } catch (error) {
    console.warn('[suite] could not add the hand-off photos', error);
    return { added: 0, failed: Array.isArray(photos) ? photos.length : 0 };
  }
}
