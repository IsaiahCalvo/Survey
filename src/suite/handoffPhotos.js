// KAL-960: the photos a hand-off carries go into the Project's Photos tab.
//
// A job file (.kvjob, from Plot or Walkthru) lists its photos in `media`,
// each with its file under media/ and the device it belongs to. A Walkthru
// walk sent straight from the shared database has them as media_assets.
// Before this, Survey only counted them ("Not brought in yet: 1 media file")
// and the Photos tab stayed empty (Grok's tester pass 1218D).
//
// Each photo gets an id made from the Project, the job and the photo's own
// id, so sending the same job again finds the photo it already added instead
// of adding a copy. The caption is the device's Tag (CAM1), so the photo can
// be told apart in the tab.
//
// jobPhotos (which photos a job file holds) lives with the job reader, so
// the "Not brought in yet" line and this agree.
//
// Pure apart from crypto.subtle and the callers' read/prepare/send, so the
// Node tests run it as it is.

export { jobPhotos } from '../../supabase/functions/_shared/suite/jobPackage.js';
import { broughtMediaId, stableId } from './walkthruHandoff.js';

const clean = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
const list = (value) => (Array.isArray(value) ? value : []);

const CAPTION_MAX = 500;

const caption = (...words) => (words.map(clean).find(Boolean) || '').slice(0, CAPTION_MAX);

/**
 * The photos of a Walkthru walk's nodes that come across as Survey Markers
 * (a node with a Category), as jobPhotos gives them; `file` is the
 * walkthrough-assets path. A plain node's photo stays in Walkthru, the same
 * rule a walk's job file follows. walkVideos gives the videos the same way.
 */
export const walkPhotos = (walk) => walkMedia(walk, 'photo');
export const walkVideos = (walk) => walkMedia(walk, 'video').map((video) => ({ ...video, kind: 'video' }));

/** What a walk read straight from the database says each device has, as jobMediaSaid gives it for a job file. */
export function walkMediaSaid(walk) {
  const nodes = new Map(list(walk?.floors).flatMap((floor) => list(floor?.nodes)).filter((node) => clean(node?.id) && node.node_type_id != null).map((node) => [node.id, node]));
  const suiteIdOf = (node) => clean(node.suite_device_id) || node.id;
  const times = new Map();
  const devices = new Map();
  for (const node of nodes.values()) { times.set(suiteIdOf(node), (times.get(suiteIdOf(node)) || 0) + 1); devices.set(suiteIdOf(node), []); }
  const all = new Set();
  for (const asset of list(walk?.mediaAssets ?? walk?.media_assets)) {
    const brought = broughtMediaId(asset);
    const key = brought && !all.has(brought) ? brought : clean(asset?.id);
    if (!key || all.has(key)) continue;
    all.add(key);
    const node = nodes.get(clean(asset?.node_id));
    if (node) devices.get(suiteIdOf(node)).push({ key, from: times.get(suiteIdOf(node)) > 1 ? node.id : null });
  }
  // A list that could not be read says nothing of what went.
  return { devices, all, out: walk?.mediaRead ? new Set() : null };
}

function walkMedia(walk, kind) {
  const nodes = new Map();
  const times = new Map();
  for (const node of list(walk?.floors).flatMap((floor) => list(floor?.nodes))) {
    if (clean(node?.id)) nodes.set(node.id, node);
    if (clean(node?.suite_device_id)) times.set(clean(node.suite_device_id), (times.get(clean(node.suite_device_id)) || 0) + 1);
  }
  const out = [];
  const seen = new Set();
  for (const asset of list(walk?.mediaAssets ?? walk?.media_assets)) {
    const brought = broughtMediaId(asset);
    const key = brought && !seen.has(brought) ? brought : clean(asset?.id);
    const file = clean(asset?.storage_path);
    const node = nodes.get(clean(asset?.node_id));
    if (!key || !file || seen.has(key) || clean(asset?.kind)?.toLowerCase() !== kind) continue;
    if (!node || node.node_type_id == null) continue;
    seen.add(key);
    const suiteId = clean(node.suite_device_id) || node.id;
    out.push({ key, file, caption: caption(node.title), suiteId, ...(times.get(suiteId) > 1 ? { deviceIds: [node.id] } : {}) });
  }
  return out;
}

/** A UUID (version 8, RFC 9562) from SHA-256 of the words: the same words, the same id. */
export async function stablePhotoId(...words) {
  if (!globalThis.crypto?.subtle) throw new Error('This device cannot make photo ids.');
  return stableId(...words);
}

/** How many photos go up at the same time: a job of 200 took minutes one by one. Each is a full picture in memory, so few. */
const PHOTOS_AT_ONCE = 4;

/**
 * Puts the photos in the Project's Photos tab.
 *   read(file)            -> Blob (null when the file is missing)
 *   prepare(blob, file)   -> {blob, mime, width, height} ready to store
 *   send({photoId, blob, mime, width, height, caption}) -> {row} | {error}
 *   stored(photo)         -> the row of a photo the Project already has, or null
 *   onRow(photo, row)     each photo that is in the Project now
 *   onStep({photo, photos}) which photo it is on, of how many
 * A photo that can't be read or stored is counted, never thrown: the
 * drawings and markers are already in.
 * @returns {Promise<{added:number, failed:number}>}
 */
export async function addHandoffPhotos({ projectId, jobId, photos, read, prepare, send, stored = null, onRow = null, onStep = null }) {
  const result = { added: 0, failed: 0 };
  if (!projectId || !list(photos).length) return result;
  const add = async (photo) => {
    try {
      const known = await stored?.(photo);
      if (known) { onRow?.(photo, known); return; }
      const blob = await read(photo.file);
      if (!blob) { result.failed += 1; return; }
      const ready = await prepare(blob, photo.file);
      const photoId = await stablePhotoId('kalvoe-handoff-photo', projectId, jobId || '', photo.key);
      const sent = await send({ photoId, ...ready, caption: photo.caption });
      if (sent?.error) { result.failed += 1; return; }
      result.added += 1;
      if (sent?.row) onRow?.(photo, sent.row);
    } catch (error) {
      console.warn('[suite] could not add a hand-off photo', error);
      result.failed += 1;
    }
  };
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(PHOTOS_AT_ONCE, photos.length) }, async () => {
    while (next < photos.length) {
      const photo = photos[next];
      next += 1;
      onStep?.({ photo: next, photos: photos.length });
      await add(photo);
    }
  }));
  return result;
}
