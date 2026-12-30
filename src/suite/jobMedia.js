// Survey #2108: a marker's photos, videos and audio go into the job file, the way
// Walkthru packs a Node's (walk-package.ts KvjobMedia): one file under media/, a
// record in `media`, and its id in the item's `mediaIds`.
//
// They live in the marker's note (`note.media`, or base64 in an old note). A
// Project photo names no device, so it isn't sent. Neither is a signature: Plot
// would show it as the device's photo, and its answer ("Signed 2026-10-26") goes.
import { normalizeNoteMedia } from '../services/surveyMediaService.js';

const isSignature = (item) => Boolean(item.lineId) && /signature$/i.test(item.name || '');
const extensionOf = (item) => /\.([a-z0-9]{1,8})$/i.exec(item.path || '')?.[1]?.toLowerCase()
  || { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/quicktime': 'mov' }[item.mime]
  || String(item.mime || '').split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'bin';

/**
 * A marker's media as job file records; `ref` is what to read, and isn't written.
 * `stepOf` gives a checklist step's words, which a photo taken for that step says.
 */
export function markerMedia(marker, { suiteId, markerId, stepOf = () => null }) {
  return normalizeNoteMedia(marker?.note)
    .filter((item) => (item.path || item.legacyDataUrl) && !isSignature(item))
    // Plot shows the first photo on the device: the marker's own before a checklist line's.
    .sort((a, b) => Number(Boolean(a.lineId)) - Number(Boolean(b.lineId)))
    .map((item) => {
      // One that came with a walk or job keeps the id it had there, so the app it goes back to knows it.
      const nativeId = item.sourceId || (item.path ? item.id : `${markerId}-${item.id}`);
      const mediaId = nativeId.replace(/[^A-Za-z0-9-]/g, '-').replace(/^-+/, '') || 'media';
      const step = item.lineId && !item.sourceId ? stepOf(marker, item.lineId) : null;
      return {
        mediaId, kind: item.kind, file: `media/${mediaId}.${extensionOf(item)}`,
        ...(item.createdAt ? { capturedAt: item.createdAt } : {}),
        ...(step ? { caption: step } : {}),
        suiteId, source: { app: 'survey', nativeId, version: 1 },
        ref: item,
      };
    });
}

// A send can be 150 MB. The rest is room for what the job says.
export const MEDIA_ROOM = 140 * 1024 * 1024;

// Read at a time. A job with hundreds of photos took minutes one by one.
const FILES_AT_ONCE = 4;

/**
 * Puts the files that fit in the job file, photos first: a long video never
 * takes their room. Never fails the send: `left` says what stayed out.
 */
export async function packMedia({ zip, media, read, room, words = ['photo or video', 'photos or videos'] }) {
  const inOrder = [...media].sort((a, b) => Number(a.kind !== 'photo') - Number(b.kind !== 'photo'));
  const files = [];
  let bytes = 0;
  let unread = 0;
  let over = 0;
  const sizeOf = ({ ref }) => Number(ref.size) || 0;
  const start = ({ ref }) => Promise.resolve().then(() => read(ref)).catch(() => null);
  const reading = [];
  for (const [at, item] of inOrder.entries()) {
    const { ref: _ref, ...record } = item;
    if (!reading.length && bytes + sizeOf(item) > room) { over += 1; continue; }
    // The next ones start now only while they surely fit: one that can't is never downloaded.
    let ahead = reading.reduce((sum, one) => sum + one.size, bytes);
    for (let next = at + reading.length; reading.length < FILES_AT_ONCE && next < inOrder.length; next += 1) {
      ahead += sizeOf(inOrder[next]);
      if (ahead > room) break;
      reading.push({ size: sizeOf(inOrder[next]), blob: start(inOrder[next]) });
    }
    const blob = await reading.shift().blob;
    if (!blob?.size) { unread += 1; continue; }
    if (bytes + blob.size > room) { over += 1; continue; }
    bytes += blob.size;
    files.push([record, await blob.arrayBuffer()]);
  }
  for (const [record, data] of files) zip.file(record.file, data);
  const thing = (n) => words[n === 1 ? 0 : 1];
  const said = [
    over ? `${over} ${thing(over)} did not fit in one send, so ${over === 1 ? 'it was' : 'they were'} left out.` : '',
    unread ? `${unread} ${thing(unread)} could not be read, so ${unread === 1 ? 'it was' : 'they were'} left out.` : '',
  ];
  return { packed: files.map(([record]) => record), left: said.filter(Boolean).join(' ') };
}
