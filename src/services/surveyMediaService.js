/**
 * surveyMediaService.js — Survey Marker media (photos, videos, audio) as real
 * files in the private `survey-media` Storage bucket.
 *
 * Contract: scratch MEDIA-CONTRACT.md (owner approval 2026-10-01). Bucket and
 * policies: supabase/proposed/20261001_survey_media_bucket.sql — until that is
 * applied every upload fails with "Media storage isn't set up yet".
 *
 * Notes keep their text where they are today; media lives in `note.media` as
 * MediaRef[] (no base64):
 *   { id, kind: 'photo'|'video'|'audio', mime, path, name, size,
 *     durationMs?, width?, height?, createdBy, createdAt }
 * Older notes carry inline base64 in `note.photos[]` / `note.videos[]`
 * ({ name, dataUrl }). normalizeNoteMedia reads both; legacy items come back as
 * { id, kind, mime, name, size, legacyDataUrl } (no path).
 * migrateLegacyNoteMedia uploads those once and returns a note without them.
 *
 * Object name: `{document_id}/{marker_id}/{media_id}.{ext}`.
 */
import { seekableSound } from '../utils/seekableSound.js';
import { supabase } from '../supabaseClient.js';
import { withUpgradeHint } from '../utils/accountPlatform.js';
import { decodePicture, isHeicBytes } from '../utils/heicPhoto.js';
import { readStoredAuthUser } from '../utils/storedAuthUser.js';
import { localDay } from '../utils/localDay.js';
import { sentAWebPage } from '../utils/webFilterAnswer.js';
import { forgetSurveyMediaCopies, keepSurveyMediaCopy, keepsMediaCopies, readSurveyMediaCopy } from './surveyMediaCopies.js';

export const SURVEY_MEDIA_BUCKET = 'survey-media';
export const SURVEY_MEDIA_LIMITS = {
  photoMaxEdge: 2560,
  videoMaxBytes: 50 * 1024 * 1024,
  audioMaxBytes: 25 * 1024 * 1024,
  // A photo that cannot be re-encoded here (e.g. HEIC on desktop Chromium) is
  // uploaded as-is; this caps that case.
  photoMaxBytes: 25 * 1024 * 1024,
};

export const SURVEY_MEDIA_NOT_SET_UP_MESSAGE = "Media storage isn't set up yet.";

// Must match allowed_mime_types in the proposed bucket migration.
export const SURVEY_MEDIA_ALLOWED_MIME_TYPES = Object.freeze([
  'image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp',
  'video/mp4', 'video/quicktime', 'video/webm',
  'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/mpeg', 'audio/webm',
  'audio/ogg', 'audio/wav', 'audio/x-wav',
]);
const ALLOWED = new Set(SURVEY_MEDIA_ALLOWED_MIME_TYPES);

const SIGNED_URL_TTL_SECONDS = 60 * 60;
const SIGNED_URL_CACHE_MS = 50 * 60 * 1000;
const PHOTO_JPEG_QUALITY = 0.85;
const REMOVE_CHUNK = 100;

export class SurveyMediaError extends Error {
  constructor(message, code, cause) {
    super(message);
    this.name = 'SurveyMediaError';
    this.code = code;
    if (cause) this.cause = cause;
  }
}

// ---------------------------------------------------------------------------
// Test seams (node tests have no Supabase client and no canvas).
// ---------------------------------------------------------------------------
let clientOverride = null;
let imageToolsOverride = null;
export function __setSurveyMediaClientForTests(client) {
  clientOverride = client || null;
  signedUrlCache.clear();
}
export function __setSurveyMediaImageToolsForTests(tools) {
  imageToolsOverride = tools || null;
}
const getClient = () => clientOverride || supabase;

// ---------------------------------------------------------------------------
// Types and classification
// ---------------------------------------------------------------------------
const MIME_ALIASES = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/heic-sequence': 'image/heic',
  'image/heif-sequence': 'image/heif',
  'video/x-m4v': 'video/mp4',
  'audio/m4a': 'audio/x-m4a',
  'audio/x-mp4': 'audio/mp4',
  'audio/mp3': 'audio/mpeg',
  'audio/x-mp3': 'audio/mpeg',
  'audio/x-mpeg': 'audio/mpeg',
  'audio/mpeg3': 'audio/mpeg',
  'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
  'audio/x-aac': 'audio/aac',
  'audio/opus': 'audio/ogg',
};

const EXTENSION_MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif',
  webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  m4a: 'audio/x-m4a', aac: 'audio/aac', mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg',
  opus: 'audio/ogg', wav: 'audio/wav', weba: 'audio/webm',
};

const MIME_EXTENSION = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/heif': 'heif', 'image/webp': 'webp',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
  'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/webm': 'webm',
  'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
};

const fileExtension = (name) => {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(String(name || ''));
  return match ? match[1].toLowerCase() : '';
};

/** `audio/webm;codecs=opus` -> `audio/webm`; aliases folded; '' when unknown. */
export function normalizeMediaMime(type, name) {
  let mime = String(type || '').split(';')[0].trim().toLowerCase();
  if (!mime || mime === 'application/octet-stream') mime = EXTENSION_MIME[fileExtension(name)] || '';
  return MIME_ALIASES[mime] || mime;
}

// Photos we can decode get re-encoded as JPEG, so a few non-bucket image types
// are still acceptable inputs.
const CONVERTIBLE_PHOTO_TYPES = new Set(['image/gif', 'image/bmp', 'image/avif']);

/** -> 'photo' | 'video' | 'audio' | null (null = not something we can store). */
export function classifyMediaFile(file) {
  if (!file) return null;
  const mime = normalizeMediaMime(file.type, file.name);
  if (!mime) return null;
  if (mime.startsWith('image/')) {
    return ALLOWED.has(mime) || CONVERTIBLE_PHOTO_TYPES.has(mime) ? 'photo' : null;
  }
  if (mime.startsWith('video/')) return ALLOWED.has(mime) ? 'video' : null;
  if (mime.startsWith('audio/')) return ALLOWED.has(mime) ? 'audio' : null;
  return null;
}

/** What to say about picked files that classifyMediaFile turned away, in one line. */
export function notMediaMessage(files) {
  return files.length > 1
    ? `${files.length} files are not photos, videos or audio recordings.`
    : `"${files[0]?.name || 'That file'}" is not a photo, video or audio recording.`;
}

const formatMb = (bytes) => {
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10} MB`;
};

/**
 * Size limits, enforced before any upload. Returns null when the file fits,
 * else a SurveyMediaError with a sentence the UI can show as-is.
 */
export function checkSurveyMediaLimits({ kind, size, name }) {
  const bytes = Number(size) || 0;
  const label = name ? `"${name}"` : `This ${kind}`;
  if (bytes <= 0) return new SurveyMediaError(`${label} is empty.`, 'empty-file');
  const max = kind === 'video' ? SURVEY_MEDIA_LIMITS.videoMaxBytes
    : kind === 'audio' ? SURVEY_MEDIA_LIMITS.audioMaxBytes
      : SURVEY_MEDIA_LIMITS.photoMaxBytes;
  if (bytes > max) {
    const noun = kind === 'video' ? 'Videos' : kind === 'audio' ? 'Audio recordings' : 'Photos';
    return new SurveyMediaError(
      `${label} is ${formatMb(bytes)}. ${noun} can be up to ${formatMb(max)}.`,
      'too-large',
    );
  }
  return null;
}

// ---------------------------------------------------------------------------
// Notes: old base64 entries and new refs
// ---------------------------------------------------------------------------
const LEGACY_FIELDS = [['photos', 'photo'], ['videos', 'video']];

const parseNote = (note) => {
  if (note && typeof note === 'object') return note;
  // document_annotations.notes is TEXT; an object round-trips as JSON text.
  if (typeof note === 'string' && note.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(note);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
};

const dataUrlMime = (dataUrl) => {
  const match = /^data:([^;,]+)[;,]/i.exec(String(dataUrl || ''));
  return match ? normalizeMediaMime(match[1]) : '';
};

const dataUrlByteLength = (dataUrl) => {
  const text = String(dataUrl || '');
  const comma = text.indexOf(',');
  if (comma < 0) return 0;
  if (!/;base64$/i.test(text.slice(0, comma))) return text.length - comma - 1;
  const b64 = text.slice(comma + 1);
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
};

const legacyItemDataUrl = (item) => {
  if (typeof item === 'string') return item;
  if (!item || typeof item !== 'object') return null;
  for (const key of ['dataUrl', 'url', 'src']) {
    if (typeof item[key] === 'string' && item[key]) return item[key];
  }
  return null;
};

const isMediaRef = (item) => Boolean(item && typeof item === 'object' && typeof item.path === 'string' && item.path);

/**
 * Every media item on a note, oldest first: legacy inline photos/videos, then
 * stored refs from `note.media`. Accepts null, plain-text notes and notes
 * serialized as JSON text.
 */
export function normalizeNoteMedia(note) {
  const source = parseNote(note);
  if (!source) return [];
  const out = [];
  const seen = new Set();
  for (const [field, kind] of LEGACY_FIELDS) {
    const list = Array.isArray(source[field]) ? source[field] : [];
    list.forEach((item, index) => {
      const dataUrl = legacyItemDataUrl(item);
      // A cache stub (saveSurveyMarkers dropped the bytes) still shows up, as unavailable.
      const omitted = Boolean(item && typeof item === 'object' && item.cacheOmitted);
      if (!dataUrl && !omitted) return;
      const id = `legacy-${kind}-${index}`;
      seen.add(id);
      out.push({
        id,
        kind,
        mime: dataUrl ? (dataUrlMime(dataUrl) || (kind === 'photo' ? 'image/jpeg' : 'video/mp4')) : '',
        name: (item && typeof item === 'object' && item.name) || `${kind === 'photo' ? 'Photo' : 'Video'} ${index + 1}`,
        size: dataUrl ? dataUrlByteLength(dataUrl) : 0,
        legacyDataUrl: dataUrl || null,
        ...(omitted && !dataUrl ? { unavailable: true } : {}),
      });
    });
  }
  const refs = Array.isArray(source.media) ? source.media : [];
  for (const ref of refs) {
    if (!isMediaRef(ref)) continue;
    const id = String(ref.id || ref.path);
    if (seen.has(id)) continue;
    seen.add(id);
    const kind = ['photo', 'video', 'audio'].includes(ref.kind) ? ref.kind : classifyMediaFile({ type: ref.mime, name: ref.path }) || 'photo';
    out.push({ ...ref, id, kind });
  }
  return out;
}

/** True when the note still carries inline base64 media that should be uploaded. */
export function noteHasLegacyMedia(note) {
  return normalizeNoteMedia(note).some((item) => !item.path && typeof item.legacyDataUrl === 'string' && item.legacyDataUrl.startsWith('data:'));
}

// lineId: the checklist line a photo or signature answers (nightly
// 'custom-answers'); such media is shown on that line, not in the note strip.
// bucket, source and sourceId: a photo or voice note that came with a walk or
// job stays where it is stored (KAL-1005).
const REF_FIELDS = ['id', 'kind', 'mime', 'path', 'bucket', 'source', 'sourceId', 'name', 'size', 'durationMs', 'width', 'height', 'createdBy', 'createdAt', 'lineId'];
const toStoredRef = (ref) => {
  const stored = {};
  for (const key of REF_FIELDS) {
    if (ref[key] !== undefined && ref[key] !== null) stored[key] = ref[key];
  }
  return stored;
};

/**
 * The note to save for an edited media list (what normalizeNoteMedia returned,
 * with items added/removed/reordered). Refs go to `note.media` (stripped of
 * anything transient such as signed URLs); legacy items that are still
 * un-migrated go back to `photos` / `videos` unchanged. Never adds base64:
 * an item is written as legacy only if it already was legacy.
 */
export function buildNoteWithMedia(note, mediaList) {
  const base = parseNote(note) || (typeof note === 'string' ? { text: note } : {});
  const next = { ...base };
  const refs = [];
  const legacy = { photos: [], videos: [] };
  for (const item of mediaList || []) {
    if (isMediaRef(item)) refs.push(toStoredRef(item));
    else if (item && (typeof item.legacyDataUrl === 'string' || item.unavailable)) {
      const field = item.kind === 'video' ? 'videos' : 'photos';
      legacy[field].push(item.unavailable && !item.legacyDataUrl
        ? { name: item.name, dataUrl: null, cacheOmitted: true }
        : { name: item.name, dataUrl: item.legacyDataUrl });
    }
  }
  next.media = refs;
  for (const field of ['photos', 'videos']) {
    if (legacy[field].length) next[field] = legacy[field];
    else delete next[field];
  }
  return next;
}

// ---------------------------------------------------------------------------
// Paths and ids
// ---------------------------------------------------------------------------
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Marker ids become one path segment of [A-Za-z0-9_-] (max 128), as the bucket policy requires. */
export function sanitizeMarkerSegment(markerId) {
  const cleaned = String(markerId || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 128);
  return cleaned || 'marker';
}

export function buildSurveyMediaPath({ documentId, markerId, mediaId, mime }) {
  const ext = MIME_EXTENSION[mime] || 'bin';
  return `${String(documentId).toLowerCase()}/${sanitizeMarkerSegment(markerId)}/${String(mediaId).toLowerCase()}.${ext}`;
}

const newMediaId = () => {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  throw new SurveyMediaError('This device cannot create media ids (crypto.randomUUID is missing).', 'unsupported-device');
};

// Content-derived id for legacy migration: two editors (or a retry) migrating
// the same base64 land on the same object instead of a duplicate.
async function contentMediaId(bytes) {
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  const b = digest.slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50; // name-based (v5-style) marker
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ---------------------------------------------------------------------------
// Errors from Storage
// ---------------------------------------------------------------------------
export function describeSurveyMediaStorageError(error, { action = 'upload', name } = {}) {
  if (error instanceof SurveyMediaError) return error;
  const message = String(error?.message || error?.error || error || '');
  const status = String(error?.statusCode || error?.status || '');
  const what = name ? `"${name}"` : 'this file';
  if (/bucket not found/i.test(message) || (status === '404' && /bucket/i.test(message))) {
    return new SurveyMediaError(SURVEY_MEDIA_NOT_SET_UP_MESSAGE, 'not-set-up', error);
  }
  if (/quota exceeded/i.test(message)) {
    return new SurveyMediaError(withUpgradeHint('Your storage is full. Free up space to add more media.', 'Or upgrade your plan for more.'), 'quota', error);
  }
  if (/maximum allowed size|payload too large|entity too large/i.test(message) || status === '413') {
    return new SurveyMediaError(`${what} is larger than media storage allows.`, 'too-large', error);
  }
  if (/mime type|invalid_mime_type|not supported/i.test(message) || status === '415') {
    return new SurveyMediaError(`${what} is not a supported photo, video or audio type.`, 'unsupported-type', error);
  }
  if (/already exists|duplicate/i.test(message) || status === '409') {
    return new SurveyMediaError(`${what} is already stored.`, 'exists', error);
  }
  if (/row-level security|unauthori[sz]ed|not authori[sz]ed|permission/i.test(message) || status === '403' || status === '401') {
    const verb = action === 'delete' ? 'remove media from' : action === 'read' ? 'view media on' : 'add media to';
    return new SurveyMediaError(`You don't have permission to ${verb} this document.`, 'forbidden', error);
  }
  if (/not found/i.test(message) || status === '404') {
    return new SurveyMediaError(`${what} could not be found in media storage.`, 'not-found', error);
  }
  if (/failed to fetch|network|load failed/i.test(message)) {
    return new SurveyMediaError(`Couldn't reach media storage. Check your connection and try again.`, 'network', error);
  }
  const verb = action === 'delete' ? 'remove' : action === 'read' ? 'open' : 'upload';
  // The file is fine and our side is not: a picked file waits, as with no signal.
  if ([error?.statusCode, error?.status].some((n) => Number(n) >= 500)) {
    return new SurveyMediaError(`Couldn't ${verb} ${what}. The problem is on our side, not yours. Try again in a minute.`, 'server', error);
  }
  return new SurveyMediaError(`Couldn't ${verb} ${what}${message ? `: ${message}` : '.'}`, `${verb}-failed`, error);
}

// ---------------------------------------------------------------------------
// Photo preparation (browser only; node tests inject tools)
// ---------------------------------------------------------------------------
const browserImageTools = {
  async decode(blob) {
    if (typeof createImageBitmap === 'function') {
      try {
        return await decodePicture(blob, { imageOrientation: 'from-image' });
      } catch (error) {
        // <img> can do no better with these two.
        if (error?.readerMissing || error?.cutOff) throw error;
      }
    }
    if (typeof Image === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return null;
    const url = URL.createObjectURL(blob);
    try {
      return await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });
    } finally {
      // An <img> keeps its decoded pixels after the URL is revoked.
      setTimeout(() => URL.revokeObjectURL(url), 0);
    }
  },
  async encodeJpeg(image, width, height, quality) {
    let canvas;
    if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(width, height);
    else if (typeof document !== 'undefined') {
      canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
    } else return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0, width, height);
    if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type: 'image/jpeg', quality });
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  },
};

const imageSize = (image) => ({
  width: Number(image?.width || image?.naturalWidth || 0),
  height: Number(image?.height || image?.naturalHeight || 0),
});

const KEEP_AS_IS_PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const ascii = (bytes, at, len) => String.fromCharCode(...bytes.subarray(at, at + len));

// JPEG segments that can carry location: APP1 (EXIF incl. GPS, XMP) and APP13
// (Photoshop/IPTC). Returns the segment ranges before the image data.
const jpegMetadataSegments = (bytes) => {
  const ranges = [];
  if (bytes.length < 4 || bytes[0] !== 0xFF || bytes[1] !== 0xD8) return ranges;
  let i = 2;
  while (i + 4 <= bytes.length && bytes[i] === 0xFF) {
    const marker = bytes[i + 1];
    if (marker === 0xDA || marker === 0xD9) break; // start of scan / end of image
    if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7) || marker === 0xFF) { i += marker === 0xFF ? 1 : 2; continue; }
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (len < 2) break;
    if (marker === 0xE1 || marker === 0xED) ranges.push([i, i + 2 + len]);
    i += 2 + len;
  }
  return ranges;
};

/** True when a JPEG/PNG/WebP carries EXIF/XMP/IPTC metadata (where GPS lives). */
export function imageHasEmbeddedMetadata(bytes, mime) {
  if (mime === 'image/jpeg') return jpegMetadataSegments(bytes).length > 0;
  if (mime === 'image/png') {
    for (let i = 8; i + 8 <= bytes.length;) {
      const len = ((bytes[i] << 24) >>> 0) + (bytes[i + 1] << 16) + (bytes[i + 2] << 8) + bytes[i + 3];
      const type = ascii(bytes, i + 4, 4);
      if (type === 'eXIf') return true;
      if ((type === 'iTXt' || type === 'zTXt' || type === 'tEXt') && /^(XML:com\.adobe\.xmp|Raw profile type (exif|iptc|xmp))/.test(ascii(bytes, i + 8, Math.min(len, 40)))) return true;
      if (type === 'IEND') break;
      i += 12 + len;
    }
    return false;
  }
  if (mime === 'image/webp') {
    if (bytes.length < 12 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP') return false;
    for (let i = 12; i + 8 <= bytes.length;) {
      const type = ascii(bytes, i, 4);
      if (type === 'EXIF' || type === 'XMP ') return true;
      const len = bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) | ((bytes[i + 7] << 24) >>> 0);
      i += 8 + len + (len & 1);
    }
    return false;
  }
  return false;
}

/** Byte-level fallback: drop APP1/APP13 from a JPEG the device cannot re-encode. */
export function stripJpegMetadata(bytes) {
  const ranges = jpegMetadataSegments(bytes);
  if (!ranges.length) return bytes;
  const parts = [];
  let at = 0;
  for (const [start, end] of ranges) { parts.push(bytes.subarray(at, start)); at = end; }
  parts.push(bytes.subarray(at));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// What the bytes are, whatever the name says: an iPhone often sends a JPEG
// still called .HEIC, and pictures from the web can be a HEIC called .jpg.
// Going by the name kept a JPEG called .png with its GPS place in it, and a
// HEIC called .jpg that nobody on Chrome could see (KAL-1052).
const pictureTypeOf = (bytes) => {
  if (!bytes) return null;
  if (bytes[0] === 0xFF && bytes[1] === 0xD8) return 'image/jpeg';
  if (ascii(bytes, 1, 3) === 'PNG') return 'image/png';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'image/webp';
  return isHeicBytes(bytes) ? 'image/heic' : null;
};
// The first bytes of a JPEG, PNG, GIF, BMP, WebP or HEIC/HEIF/AVIF file.
const looksLikePicture = (bytes) => (bytes[0] === 0xFF && bytes[1] === 0xD8)
  || ascii(bytes, 1, 3) === 'PNG' || ascii(bytes, 0, 3) === 'GIF' || ascii(bytes, 0, 2) === 'BM'
  || ascii(bytes, 0, 4) === 'RIFF' || ascii(bytes, 4, 4) === 'ftyp';

const readBytes = async (file) => {
  try {
    if (typeof file?.arrayBuffer === 'function') return new Uint8Array(await file.arrayBuffer());
  } catch { /* unreadable: treat as unknown */ }
  return null;
};

/**
 * Downscale to `photoMaxEdge` JPEG unless already small. "Small" = longest
 * edge within the limit AND a type every viewer can show (JPEG/PNG/WebP);
 * HEIC/HEIF/GIF/etc. are re-encoded when this device can decode them. If it
 * cannot (HEIC on desktop Chromium), the original is kept when the bucket
 * accepts its type. Re-encoding drops EXIF (incl. GPS); a small photo that
 * still carries EXIF/XMP/IPTC is re-encoded too (JPEGs fall back to a
 * byte-level APP1/APP13 strip when this device cannot re-encode).
 * -> { blob, mime, width?, height? }
 */
export async function preparePhotoForUpload(file, namedMime) {
  const tools = imageToolsOverride || browserImageTools;
  let image = null;
  let noReader = null;
  let cutOff = false;
  try {
    image = await tools.decode(file);
  } catch (error) {
    cutOff = error?.cutOff === true;
    if (error?.readerMissing) noReader = error.message;
  }
  const { width, height } = imageSize(image);
  const longest = Math.max(width, height);
  const maxEdge = SURVEY_MEDIA_LIMITS.photoMaxEdge;
  const bytes = await readBytes(file);
  const mime = pictureTypeOf(bytes) || namedMime;
  // Small photos skip re-encoding only when they carry no EXIF/XMP/IPTC, so a
  // phone photo's GPS location never reaches storage at any size.
  const hasMetadata = !bytes || imageHasEmbeddedMetadata(bytes, mime);
  try {
    if (image && longest > 0) {
      if (longest <= maxEdge && KEEP_AS_IS_PHOTO_TYPES.has(mime) && !hasMetadata) {
        return { blob: file, mime, width, height };
      }
      const scale = Math.min(1, maxEdge / longest);
      const outW = Math.max(1, Math.round(width * scale));
      const outH = Math.max(1, Math.round(height * scale));
      const jpeg = await tools.encodeJpeg(image, outW, outH, PHOTO_JPEG_QUALITY);
      if (jpeg && jpeg.size > 0) return { blob: jpeg, mime: 'image/jpeg', width: outW, height: outH };
    }
  } finally {
    try { image?.close?.(); } catch { /* ImageBitmap only */ }
  }
  // Some other file under a picture's name (a .jpg that holds text) would be
  // saved and then show as a broken picture. A real photo this device can't
  // decode is still kept.
  if (cutOff || (!image && bytes && KEEP_AS_IS_PHOTO_TYPES.has(mime) && !looksLikePicture(bytes))) {
    throw new SurveyMediaError(`"${file?.name || 'This photo'}" is not a picture, or the file is damaged.`, 'unsupported-type');
  }
  if (!ALLOWED.has(mime)) {
    throw new SurveyMediaError(noReader || `"${file?.name || 'This photo'}" could not be read on this device. Try a JPEG or PNG.`, 'unsupported-type');
  }
  const blob = mime === 'image/jpeg' && bytes && hasMetadata
    ? new Blob([stripJpegMetadata(bytes)], { type: mime })
    : file;
  return { blob, mime, ...(longest > 0 ? { width, height } : {}), ...(noReader ? { noReader } : {}) };
}

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------
// With no internet an expired sign-in reads as "no session", though it is still
// saved here and works again once the internet is back.
async function currentUserId(client) {
  const saved = () => readStoredAuthUser(client.auth?.storageKey)?.id || null;
  if (globalThis.navigator?.onLine === false && saved()) return saved();
  try {
    const { data } = await client.auth.getSession();
    return data?.session?.user?.id || saved();
  } catch {
    return saved();
  }
}

async function accessToken(client) {
  try {
    const { data } = await client.auth.getSession();
    return data?.session?.access_token || null;
  } catch {
    return null;
  }
}

// Upload with real progress events. supabase-js has no progress callback, so
// when one is asked for (and this is a browser) the same POST the SDK makes
// goes through XMLHttpRequest. Anything missing -> SDK upload.
async function uploadWithProgress(client, path, blob, mime, onProgress) {
  const storageUrl = client?.storage?.url || (client?.storageUrl ? String(client.storageUrl) : '');
  const apiKey = client?.supabaseKey;
  const token = await accessToken(client);
  if (typeof XMLHttpRequest === 'undefined' || typeof FormData === 'undefined' || !storageUrl || !apiKey || !token) {
    return null;
  }
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${storageUrl}/object/${SURVEY_MEDIA_BUCKET}/${path}`);
    xhr.setRequestHeader('apikey', apiKey);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(0.99, event.loaded / event.total));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve({ error: null });
      let body = {};
      try { body = JSON.parse(xhr.responseText || '{}'); } catch { /* not JSON */ }
      resolve({ error: { message: body.message || body.error || `HTTP ${xhr.status}`, statusCode: String(body.statusCode || xhr.status), status: xhr.status } });
    };
    xhr.onerror = () => resolve({ error: { message: 'Failed to fetch (network error)' } });
    const form = new FormData();
    form.append('cacheControl', '3600');
    form.append('', blob);
    xhr.send(form);
  });
}

async function putObject(client, path, blob, mime, onProgress) {
  // The SDK posts a Blob as multipart; the part's type is the Blob's own type,
  // so make sure it carries the (normalized) contentType.
  const body = blob.type === mime ? blob : new Blob([blob], { type: mime });
  if (typeof onProgress === 'function') {
    const viaXhr = await uploadWithProgress(client, path, body, mime, onProgress);
    if (viaXhr) return viaXhr;
  }
  return client.storage.from(SURVEY_MEDIA_BUCKET).upload(path, body, {
    contentType: mime,
    upsert: false,
    cacheControl: '3600',
  });
}

/**
 * Upload one file for a Survey Marker. -> MediaRef.
 * Throws SurveyMediaError with a user-facing message (`code` says why:
 * 'not-set-up', 'no-document', 'unsupported-type', 'too-large', 'quota',
 * 'forbidden', 'network', 'server', 'upload-failed').
 */
export async function uploadSurveyMedia({ documentId, markerId, file, kind, durationMs, onProgress, mediaId, _allowExisting = false } = {}) {
  const client = getClient();
  if (!client?.storage) {
    throw new SurveyMediaError('Media needs a connection to your account. Sign in and try again.', 'offline');
  }
  if (!documentId || !UUID_RE.test(String(documentId))) {
    throw new SurveyMediaError('Save this document to your account before adding media.', 'no-document');
  }
  if (!markerId) throw new SurveyMediaError('Pick a Survey Marker before adding media.', 'no-marker');
  if (!file || typeof file.size !== 'number') throw new SurveyMediaError('No file to upload.', 'empty-file');

  const resolvedKind = kind || classifyMediaFile(file);
  const inputMime = normalizeMediaMime(file.type, file.name)
    || (resolvedKind === 'audio' ? 'audio/mp4' : resolvedKind === 'video' ? 'video/mp4' : '');
  if (!resolvedKind || !['photo', 'video', 'audio'].includes(resolvedKind)) {
    throw new SurveyMediaError(`"${file.name || 'This file'}" is not a photo, video or audio recording.`, 'unsupported-type');
  }
  const name = file.name || `${resolvedKind}-${localDay()}`;

  // Cheap checks first (before decoding a photo or touching the network).
  if (resolvedKind !== 'photo') {
    if (!ALLOWED.has(inputMime)) {
      throw new SurveyMediaError(`"${name}" is not a supported ${resolvedKind} type.`, 'unsupported-type');
    }
    const limitError = checkSurveyMediaLimits({ kind: resolvedKind, size: file.size, name });
    if (limitError) throw limitError;
  } else if (file.size <= 0) {
    throw checkSurveyMediaLimits({ kind: 'photo', size: 0, name });
  }

  onProgress?.(0);
  let blob = file;
  let mime = inputMime;
  let dims = {};
  if (resolvedKind === 'photo') {
    const prepared = await preparePhotoForUpload(file, inputMime);
    blob = prepared.blob;
    mime = prepared.mime;
    if (prepared.width && prepared.height) dims = { width: prepared.width, height: prepared.height };
    const limitError = checkSurveyMediaLimits({ kind: 'photo', size: blob.size, name });
    if (limitError) throw limitError;
  } else if (resolvedKind === 'audio') {
    blob = await seekableSound(file);
  }

  const id = mediaId || newMediaId();
  const path = buildSurveyMediaPath({ documentId, markerId, mediaId: id, mime });
  let result;
  try {
    result = await putObject(client, path, blob, mime, onProgress);
  } catch (err) {
    throw describeSurveyMediaStorageError(err, { action: 'upload', name });
  }
  if (result?.error) {
    const described = describeSurveyMediaStorageError(result.error, { action: 'upload', name });
    if (!(_allowExisting && described.code === 'exists')) throw described;
  }
  onProgress?.(1);

  const createdBy = await currentUserId(client);
  await keepSurveyMediaCopy(createdBy, path, blob);
  const ref = {
    id,
    kind: resolvedKind,
    mime,
    path,
    name,
    size: blob.size,
    ...(resolvedKind !== 'photo' && Number(durationMs) > 0 ? { durationMs: Math.round(Number(durationMs)) } : {}),
    ...dims,
    createdBy,
    createdAt: new Date().toISOString(),
  };
  return ref;
}

// ---------------------------------------------------------------------------
// Read (signed URLs) and delete
// ---------------------------------------------------------------------------
const signedUrlCache = new Map(); // bucket:path -> { url, expiresAt } | { promise }

// Links to files kept on this device: path -> object URL.
const copyUrls = new Map();
const COPY_SIGN_TIMEOUT_MS = 5000;

function forgetCopies(paths) {
  for (const path of paths) {
    const url = copyUrls.get(path);
    if (url) URL.revokeObjectURL(url);
    copyUrls.delete(path);
  }
  void forgetSurveyMediaCopies(paths);
}

function copyUrl(path, blob) {
  if (!blob) return null;
  if (!copyUrls.has(path)) copyUrls.set(path, URL.createObjectURL(blob));
  return copyUrls.get(path);
}

// The first look at a file of a document kept on this device: downloaded once,
// kept, and shown from here. A video streams instead.
async function keepShownFile(actorId, ref, url) {
  if (ref.kind === 'video' || !(await keepsMediaCopies(actorId, ref.path))) return null;
  try {
    const response = await fetch(url);
    const blob = response.ok && !sentAWebPage(response) ? await response.blob() : null;
    return blob && await keepSurveyMediaCopy(actorId, ref.path, blob) ? blob : null;
  } catch {
    return null;
  }
}

/**
 * A link for a ref (cached ~50 min), or the legacy data URL. The server is
 * asked each time; a file kept on this device is then shown from here, and
 * with no server it opens from here too.
 */
export async function getSurveyMediaUrl(ref) {
  if (!ref) return null;
  if (!ref.path) return typeof ref.legacyDataUrl === 'string' ? ref.legacyDataUrl : (typeof ref.url === 'string' ? ref.url : null);
  const bucket = typeof ref.bucket === 'string' && ref.bucket.trim() ? ref.bucket.trim() : SURVEY_MEDIA_BUCKET;
  const cacheKey = `${bucket}:${ref.path}`;
  const now = Date.now();
  const cached = signedUrlCache.get(cacheKey);
  if (cached?.url && cached.expiresAt > now) return cached.url;
  if (cached?.promise) return cached.promise;
  const client = getClient();
  if (!client?.storage) throw new SurveyMediaError('Media needs a connection to your account.', 'offline');
  const promise = (async () => {
    const actorId = bucket === SURVEY_MEDIA_BUCKET ? await currentUserId(client) : null;
    const kept = await readSurveyMediaCopy(actorId, ref.path);
    if (kept && globalThis.navigator?.onLine === false) return copyUrl(ref.path, kept);
    let response;
    let timer;
    try {
      const signing = client.storage.from(bucket).createSignedUrl(ref.path, SIGNED_URL_TTL_SECONDS);
      response = await (kept ? Promise.race([signing, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Network timeout')), COPY_SIGN_TIMEOUT_MS);
      })]) : signing);
    } catch (err) {
      response = { error: err };
    } finally {
      clearTimeout(timer);
    }
    const signed = response?.data?.signedUrl;
    if (response?.error || !signed) {
      const error = describeSurveyMediaStorageError(response?.error || 'No signed URL returned', { action: 'read', name: ref.name });
      if (kept && error.code === 'network') return copyUrl(ref.path, kept);
      if (kept && ['forbidden', 'not-found'].includes(error.code)) forgetCopies([ref.path]);
      throw error;
    }
    const url = copyUrl(ref.path, kept || await keepShownFile(actorId, ref, signed)) || signed;
    signedUrlCache.set(cacheKey, { url, expiresAt: Date.now() + SIGNED_URL_CACHE_MS });
    return url;
  })();
  signedUrlCache.set(cacheKey, { promise });
  try {
    return await promise;
  } finally {
    // A failure, or a copy shown with no server: ask again next time.
    if (signedUrlCache.get(cacheKey)?.promise === promise) signedUrlCache.delete(cacheKey);
  }
}

/** The file behind a ref (or an old inline one) as a Blob; null when it can't be read. */
export async function readSurveyMedia(ref) {
  if (!ref?.path) return ref?.legacyDataUrl ? dataUrlToBlob(ref.legacyDataUrl)?.blob ?? null : null;
  const response = await fetch(await getSurveyMediaUrl(ref));
  return response.ok && !sentAWebPage(response) ? response.blob() : null;
}

/** The signed-in user's id (from the local session; no network), or null. */
export async function getSurveyMediaUserId() {
  const client = getClient();
  if (!client?.auth) return null;
  return currentUserId(client);
}

const parentFolder = (path) => {
  const slash = String(path).lastIndexOf('/');
  return slash > 0 ? String(path).slice(0, slash) : '';
};
const baseName = (path) => String(path).slice(String(path).lastIndexOf('/') + 1);

// Every entry of one folder (Storage lists at most `limit` per call).
const LIST_PAGE = 1000;
async function listAll(bucket, prefix) {
  const entries = [];
  for (let offset = 0; ; offset += LIST_PAGE) {
    const { data, error } = await bucket.list(prefix, { limit: LIST_PAGE, offset });
    if (error) throw error;
    const page = Array.isArray(data) ? data : [];
    entries.push(...page);
    if (page.length < LIST_PAGE) return entries;
  }
}

/**
 * Remove stored media objects and say what happened to each path:
 *   deleted   - removed now;
 *   gone      - not in storage (already removed, or no longer visible to this
 *               user - e.g. another editor's upload once its document was
 *               purged; the server-side orphan sweep owns those);
 *   forbidden - still there, and this user may not remove it (the
 *               survey_media_delete policy allows only the uploader or the
 *               document's owner);
 *   failed    - storage could not be reached / unexpected error: retry later.
 * Storage answers a delete that row-level security refuses with an empty
 * success, not a 403, so a path the delete did not confirm is looked up in
 * its folder to tell "gone" from "forbidden". Never throws.
 */
export async function deleteSurveyMediaPaths(paths) {
  const result = { deleted: [], gone: [], forbidden: [], failed: [] };
  const unique = [...new Set((paths || []).filter((path) => typeof path === 'string' && path))];
  if (unique.length === 0) return result;
  unique.forEach((path) => {
    signedUrlCache.delete(`${SURVEY_MEDIA_BUCKET}:${path}`);
    signedUrlCache.delete(path);
  });
  forgetCopies(unique);
  const client = getClient();
  if (!client?.storage) {
    unique.forEach((path) => result.failed.push({ path, code: 'offline' }));
    return result;
  }
  const bucket = client.storage.from(SURVEY_MEDIA_BUCKET);
  const unconfirmed = [];
  for (let i = 0; i < unique.length; i += REMOVE_CHUNK) {
    const chunk = unique.slice(i, i + REMOVE_CHUNK);
    let response;
    try {
      response = await bucket.remove(chunk);
    } catch (err) {
      const { code } = describeSurveyMediaStorageError(err, { action: 'delete' });
      chunk.forEach((path) => result.failed.push({ path, code }));
      continue;
    }
    if (response?.error) {
      const { code } = describeSurveyMediaStorageError(response.error, { action: 'delete' });
      if (code !== 'not-found' && code !== 'forbidden') {
        chunk.forEach((path) => result.failed.push({ path, code }));
        continue;
      }
    }
    const removedNames = new Set((Array.isArray(response?.data) ? response.data : [])
      .map((entry) => entry?.name).filter(Boolean));
    for (const path of chunk) {
      if (removedNames.has(path)) result.deleted.push(path);
      else unconfirmed.push(path);
    }
  }
  const byFolder = new Map();
  for (const path of unconfirmed) {
    const folder = parentFolder(path);
    if (!byFolder.has(folder)) byFolder.set(folder, []);
    byFolder.get(folder).push(path);
  }
  for (const [folder, folderPaths] of byFolder) {
    let present;
    try {
      present = new Set((await listAll(bucket, folder)).map((entry) => entry?.name).filter(Boolean));
    } catch (err) {
      const { code } = describeSurveyMediaStorageError(err, { action: 'read' });
      folderPaths.forEach((path) => result.failed.push({ path, code }));
      continue;
    }
    for (const path of folderPaths) {
      if (present.has(baseName(path))) result.forbidden.push(path);
      else result.gone.push(path);
    }
  }
  return result;
}

/**
 * Remove one stored media object. No-op (true) for legacy inline items.
 * Throws SurveyMediaError: code 'forbidden' when the object stays because this
 * user may not remove it; any other code is worth retrying (network ...).
 */
export async function deleteSurveyMedia(ref) {
  if (!ref?.path) return true;
  if (typeof ref.bucket === 'string' && ref.bucket && ref.bucket !== SURVEY_MEDIA_BUCKET) return true;
  const client = getClient();
  if (!client?.storage) throw new SurveyMediaError('Media needs a connection to your account.', 'offline');
  const outcome = await deleteSurveyMediaPaths([ref.path]);
  if (outcome.failed.length > 0) {
    const code = outcome.failed[0].code || 'delete-failed';
    throw new SurveyMediaError(
      code === 'network'
        ? "Couldn't reach media storage. Check your connection and try again."
        : `Couldn't remove ${ref.name ? `"${ref.name}"` : 'this file'}.`,
      code,
    );
  }
  if (outcome.forbidden.length > 0) {
    throw new SurveyMediaError("You don't have permission to remove this file.", 'forbidden');
  }
  return true;
}

/**
 * Every stored media path of a document that this user can see (its owner
 * sees all of them while the document row exists). Throws on a storage error,
 * so "could not list" is never mistaken for "no media".
 */
export async function listSurveyMediaForDocument(documentId) {
  const client = getClient();
  if (!client?.storage || !documentId) return [];
  const bucket = client.storage.from(SURVEY_MEDIA_BUCKET);
  const paths = [];
  for (const folder of await listAll(bucket, String(documentId))) {
    if (!folder?.name) continue;
    // Folders come back with id null; files directly under the document (none expected) have an id.
    const prefix = `${documentId}/${folder.name}`;
    if (folder.id) {
      paths.push(prefix);
      continue;
    }
    for (const file of await listAll(bucket, prefix)) if (file?.name) paths.push(`${prefix}/${file.name}`);
  }
  return paths;
}

/**
 * Best-effort clean-up of a document's media: removes every object this user
 * may remove - all of them while the document row exists and they own it,
 * only their own uploads after that ("delete forever" runs this AFTER the
 * purge, so only the caller's own uploads). Never throws. `leftover` names the
 * paths that are still stored (failed, or not allowed); `outcome.failed` is
 * the retryable subset.
 */
export async function removeSurveyMediaForDocument(documentId) {
  if (!documentId) return { removed: 0, leftover: [] };
  let paths;
  try {
    paths = await listSurveyMediaForDocument(documentId);
  } catch (error) {
    return { removed: 0, leftover: [], error };
  }
  const outcome = await deleteSurveyMediaPaths(paths);
  return {
    removed: outcome.deleted.length,
    leftover: [...outcome.failed.map((entry) => entry.path), ...outcome.forbidden],
    outcome,
  };
}

// ---------------------------------------------------------------------------
// Legacy base64 -> stored refs
// ---------------------------------------------------------------------------
function dataUrlToBlob(dataUrl) {
  const comma = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || comma < 0) return null;
  const header = dataUrl.slice(5, comma);
  const mime = normalizeMediaMime(header.split(';')[0]);
  const payload = dataUrl.slice(comma + 1);
  let bytes;
  if (/;base64/i.test(header)) {
    const binary = globalThis.atob(payload);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  } else {
    bytes = new TextEncoder().encode(decodeURIComponent(payload));
  }
  return { blob: new Blob([bytes], { type: mime }), bytes, mime };
}

const withFileName = (blob, name, mime) => {
  if (typeof File === 'function') return new File([blob], name, { type: mime });
  const copy = new Blob([blob], { type: mime });
  Object.defineProperty(copy, 'name', { value: name });
  return copy;
};

/**
 * Upload a note's legacy inline photos/videos once and return the note with
 * refs in `note.media` and the base64 gone. Returns the SAME note object when
 * there is nothing to migrate (so callers can skip the write). Items that fail
 * to upload stay inline; if every item fails, the first error is thrown (e.g.
 * 'not-set-up' before the bucket exists) and nothing changes.
 * Uploads use content-derived ids, so a retry or a second editor migrating the
 * same note reuses the object instead of duplicating it.
 */
export async function migrateLegacyNoteMedia({ documentId, markerId, note } = {}) {
  const items = normalizeNoteMedia(note);
  const pending = items.filter((item) => !item.path && typeof item.legacyDataUrl === 'string' && item.legacyDataUrl.startsWith('data:'));
  if (!pending.length) return note;

  const migrated = new Map(); // legacy id -> ref
  let firstError = null;
  for (const item of pending) {
    try {
      const decoded = dataUrlToBlob(item.legacyDataUrl);
      if (!decoded || decoded.blob.size === 0) continue;
      const mime = decoded.mime || item.mime;
      const kind = classifyMediaFile({ type: mime, name: item.name }) || item.kind;
      const mediaId = await contentMediaId(decoded.bytes);
      const file = withFileName(decoded.blob, item.name, mime);
      const ref = await uploadSurveyMedia({ documentId, markerId, file, kind, mediaId, _allowExisting: true });
      migrated.set(item.id, ref);
    } catch (err) {
      if (!firstError) firstError = err;
      // Bucket missing / no access / offline: no point trying the rest now.
      if (['not-set-up', 'forbidden', 'offline', 'no-document', 'network', 'quota'].includes(err?.code)) break;
    }
  }
  if (!migrated.size) {
    if (firstError) throw firstError;
    return note;
  }
  const nextList = items.map((item) => migrated.get(item.id) || item);
  // Keep legacy order: migrated items sit where their base64 was (oldest first).
  return buildNoteWithMedia(note, nextList);
}
