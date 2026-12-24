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

/** A marker's media as job file records; `ref` is what to read, and isn't written. */
export function markerMedia(marker, { suiteId, markerId }) {
  return normalizeNoteMedia(marker?.note)
    .filter((item) => (item.path || item.legacyDataUrl) && !isSignature(item))
    // Plot shows the first photo on the device: the marker's own before a checklist line's.
    .sort((a, b) => Number(Boolean(a.lineId)) - Number(Boolean(b.lineId)))
    .map((item) => {
      // One that came with a walk or job keeps the id it had there, so the app it goes back to knows it.
      const nativeId = item.sourceId || (item.path ? item.id : `${markerId}-${item.id}`);
      const mediaId = nativeId.replace(/[^A-Za-z0-9-]/g, '-').replace(/^-+/, '') || 'media';
      return {
        mediaId, kind: item.kind, file: `media/${mediaId}.${extensionOf(item)}`,
        ...(item.createdAt ? { capturedAt: item.createdAt } : {}),
        suiteId, source: { app: 'survey', nativeId, version: 1 },
        ref: item,
      };
    });
}

/**
 * Puts the files in the job file. Never fails the send: `left` says what stayed out.
 * `some` takes the ones that fit; without it they go all together or not at all.
 */
export async function packMedia({ zip, media, read, room, some = false }) {
  const nothing = { packed: [], left: 'Photos and videos were left out: with them the job is over 150 MB.' };
  const total = media.reduce((sum, { ref }) => sum + (Number(ref.size) || 0), 0);
  if (total > room && !some) return nothing;
  const files = [];
  let bytes = 0;
  let unread = 0;
  let over = 0;
  for (const { ref, ...record } of media) {
    if (some && bytes + (Number(ref.size) || 0) > room) { over += 1; continue; }
    const blob = await Promise.resolve().then(() => read(ref)).catch(() => null);
    if (!blob?.size) { unread += 1; continue; }
    if (bytes + blob.size > room) {
      if (!some) return nothing;
      over += 1;
      continue;
    }
    bytes += blob.size;
    files.push([record, await blob.arrayBuffer()]);
  }
  for (const [record, data] of files) zip.file(record.file, data);
  const thing = (n) => (some ? (n === 1 ? 'photo' : 'photos') : n === 1 ? 'photo or video' : 'photos or videos');
  const said = [
    over ? `${over} ${thing(over)} did not fit in one send, so ${over === 1 ? 'it was' : 'they were'} left out.` : '',
    unread ? `${unread} ${thing(unread)} could not be read, so ${unread === 1 ? 'it was' : 'they were'} left out.` : '',
  ];
  return { packed: files.map(([record]) => record), left: said.filter(Boolean).join(' ') };
}
