// KAL-960: the browser half of handoffPhotos.js. Reads each photo, makes it
// ready the way the Photos tab's own Add photo does (no location data kept,
// longest side capped, JPEG/PNG/WebP), and stores it in the Project.
import { normalizeMediaMime, preparePhotoForUpload } from '../services/surveyMediaService';
import { PHOTO_MAX_BYTES, photoMimeAllowed } from '../projectPhotos/projectPhotos.js';
import { sendProjectPhoto } from '../projectPhotos/projectPhotosOffline.js';
import { addHandoffPhotos } from './handoffPhotos.js';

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

/**
 * read(path) -> Blob or null. Returns {added, failed}; never throws, since
 * the drawings and markers are already in when this runs.
 */
export async function addPhotosToProject({ supabase, projectId, jobId, photos, read }) {
  try {
    return await addHandoffPhotos({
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
