// The photos, voice notes and videos a walk or job brings, on the device they belong
// to (KAL-1005). They used to land in the Project's Photos tab only, with no
// device to be found from, and a voice note came through one of the two ways
// in. Each file is stored once, and the Survey Marker points at it:
//   - one a marker in this Project already has, from an earlier send: that;
//   - a photo going into a Project: the Photos tab's own file;
//   - one of a Walkthru walk: the walk's own file, which everyone in the
//     Project can read once the walk is recorded on it;
//   - else the file is stored on the marker, like one taken in Survey.
// What was brought is kept in the marker's suiteWalkBaseline, so a photo the
// field took off the device stays off on the next send.
import { PROJECT_PHOTOS_BUCKET } from '../projectPhotos/projectPhotos.js';
import { stablePhotoId } from './handoffPhotos.js';
import { WALKTHRU_ASSETS_BUCKET } from './projectWalks.js';

const list = (value) => (Array.isArray(value) ? value : []);
const NAMES = { photo: 'Photo', audio: 'Voice note', video: 'Video' };
const VIDEO_TYPES = { webm: 'video/webm', mov: 'video/quicktime' };
const mimeOf = (path, kind) => (kind === 'video' ? VIDEO_TYPES[/\.([a-z0-9]+)$/i.exec(path || '')?.[1]?.toLowerCase()] || 'video/mp4' : {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
  webm: 'audio/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', mp4: 'audio/mp4',
}[/\.([a-z0-9]+)$/i.exec(path || '')?.[1]?.toLowerCase()] || (kind === 'audio' ? 'audio/mp4' : 'image/jpeg'));

/** The marker's note with these added, each once and never one the field took off. */
export function withBroughtMedia(marker, refs) {
  const note = marker.note && typeof marker.note === 'object' ? marker.note : (marker.note ? { text: marker.note } : {});
  const media = list(note.media);
  const brought = new Set(list(marker.suiteWalkBaseline?.media));
  const has = new Set(media.flatMap((item) => [item?.id, item?.sourceId, item?.path]).filter(Boolean));
  const added = refs.filter((ref) => !brought.has(ref.sourceId) && !has.has(ref.id) && !has.has(ref.sourceId) && !has.has(ref.path));
  for (const ref of refs) brought.add(ref.sourceId);
  return {
    ...marker,
    note: added.length ? { ...note, media: [...media, ...added] } : marker.note,
    suiteWalkBaseline: { ...marker.suiteWalkBaseline, media: [...brought] },
  };
}

const photoRef = (photo, row, now) => ({
  id: `project-photo-${row.id}`, sourceId: photo.key, kind: 'photo', bucket: PROJECT_PHOTOS_BUCKET, source: 'handoff',
  path: row.path, mime: mimeOf(row.path, 'photo'), name: photo.caption || 'Photo',
  ...(row.width && row.height ? { width: row.width, height: row.height } : {}), createdAt: row.created_at || now,
});

/** The Walkthru assets with these ids this person can open: id -> storage path. */
async function walkAssetPaths(supabase, ids) {
  const found = new Map();
  if (typeof supabase?.schema !== 'function') return found;
  // The ids go in the address, which has a limit: a hundred at a time.
  for (let at = 0; at < ids.length; at += 100) {
    try {
      const { data } = await supabase.schema('walkthru').from('media_assets').select('id, storage_path, duration_ms').in('id', ids.slice(at, at + 100));
      for (const row of list(data)) if (row.storage_path) found.set(row.id, row);
    } catch { /* these are not known here */ }
  }
  return found;
}

/**
 * @param {object} input
 * @param {Array<{key:string,file:string,caption?:string,suiteId?:string,deviceIds?:string[]}>} input.photos
 * @param {Array<{key:string,file:string,suiteId:string,walkthruId?:string,createdAt?:string}>} input.recordings
 *   voice notes and videos (`kind` 'video'); a walk read directly already has its voice notes on the nodes
 * @param {(file:string)=>Promise<Blob|null>} input.read
 * @param {boolean} [input.fromWalk]  `file` is a path in Walkthru's own storage
 * @param {boolean} [input.isWalk]  Walkthru sent it, as a job file too
 * @param {Array<{markers:object}>} [input.files]  the Project's files as they are now
 * @param {(input:object)=>Promise<{added:number,failed:number}>} [input.addPhotos]  addPhotosToProject
 * @param {(input:object)=>Promise<object>} [input.upload]  uploadSurveyMedia
 * @returns {Promise<{photos:object|null, attach:(input:{documentId:string,markers:object})=>Promise<void>}>}
 */
export async function openDeviceMedia({
  supabase, projectId = null, jobId = null, otherJobIds = [], photos = [], recordings = [], read,
  fromWalk = false, isWalk = fromWalk, files = [], addPhotos, upload, now = new Date().toISOString(),
}) {
  const refs = new Map(); // key -> ref
  const wanted = new Set([...photos, ...recordings].map((item) => item.key));
  for (const file of files) {
    for (const marker of Object.values(file.markers || {})) {
      for (const item of list(marker?.note?.media)) {
        const key = item?.sourceId || /^walkthru-audio-(.+)$/.exec(item?.id || '')?.[1];
        // A file stored on another drawing's marker is that drawing's to open.
        if (key && item.bucket && wanted.has(key) && !refs.has(key)) refs.set(key, { ...item, sourceId: key });
      }
    }
  }
  let result = null;
  if (projectId && photos.length) {
    result = await addPhotos({
      supabase, projectId, jobId, otherJobIds, photos, read,
      onRow: (photo, row) => refs.set(photo.key, photoRef(photo, row, now)),
    });
  }
  const left = [...photos.map((item) => ({ ...item, kind: 'photo' })), ...recordings.map((item) => ({ ...item, kind: item.kind || 'audio' }))]
    .filter((item) => item.suiteId && !refs.has(item.key) && !(projectId && item.kind === 'photo'));
  const paths = fromWalk ? new Map() : await walkAssetPaths(supabase, left.map((item) => item.walkthruId || item.key));
  for (const item of left) {
    const row = fromWalk ? { storage_path: item.file } : paths.get(item.walkthruId || item.key);
    if (!row) continue;
    refs.set(item.key, {
      id: `walkthru-${item.kind}-${item.key}`, sourceId: item.key, kind: item.kind, bucket: WALKTHRU_ASSETS_BUCKET, source: 'walkthru',
      path: row.storage_path, mime: mimeOf(row.storage_path, item.kind), name: item.caption || NAMES[item.kind],
      ...(row.duration_ms > 0 ? { durationMs: Math.round(row.duration_ms) } : {}), createdAt: item.createdAt || now,
    });
  }
  const byDevice = new Map();
  for (const item of [...photos, ...recordings]) {
    if (item.suiteId) byDevice.set(item.suiteId, [...(byDevice.get(item.suiteId) || []), item]);
  }
  const attach = async ({ documentId, markers }) => {
    for (const [key, marker] of Object.entries(markers)) {
      const from = marker?.suiteWalkBaseline?.from;
      // A copy has the same shared id: each one gets its own. One Plot took over has Plot's id, so what a walk brings can't tell.
      const unknown = !from || Boolean(isWalk && marker.suiteOrigin?.pageId);
      const own = (byDevice.get(marker?.suiteId) || []).filter(({ deviceIds }) => !deviceIds || unknown || deviceIds.includes(from));
      if (!own.length) continue;
      const brought = [];
      for (const item of own) {
        const known = refs.get(item.key);
        if (known) { brought.push(known); continue; }
        // Its own photo coming back in its own job: already here, so nothing to upload.
        const held = list(marker.note?.media).find((media) => media?.id === item.key || media?.sourceId === item.key);
        if (held) { brought.push({ ...held, sourceId: item.key }); continue; }
        if (list(marker.suiteWalkBaseline?.media).includes(item.key) || !upload) continue;
        try {
          const blob = await read(item.file);
          if (!blob) continue;
          const name = String(item.file).replace(/^.*\//, '');
          const kind = recordings.includes(item) ? item.kind || 'audio' : 'photo';
          const mime = mimeOf(name, kind);
          const ref = await upload({
            documentId, markerId: key, kind,
            file: new File([blob], name, { type: mime }), _allowExisting: true,
            mediaId: await stablePhotoId('kalvoe-handoff-media', documentId, item.key),
          });
          brought.push({ ...ref, sourceId: item.key, name: item.caption || NAMES[kind] });
        } catch (error) {
          console.warn('[suite] could not add a device’s photo, voice note or video', error);
        }
      }
      if (brought.length) markers[key] = withBroughtMedia(marker, brought);
    }
  };
  return { photos: result, attach };
}
