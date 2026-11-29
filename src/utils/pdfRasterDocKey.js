// Per-instance raster-cache namespace for a loaded pdf.js document.
//
// Why object identity instead of pdf.js `fingerprints[0]`:
//   pdf.js derives `fingerprints[0]` from trailer `/ID[0]` (the original
//   document ID, which stays identical across copies, revisions, templates, and
//   saved-as exports) or MD5 of only the first 1024 bytes when `/ID` is absent
//   (which collides across distinct PDFs generated with a shared header/font).
//   Keying module-level PAGE_RASTER_CACHE / PAGE_THUMBS / PAGE_THUMB_LISTENERS
//   by `fingerprints[0]` caused Tab B at 0° (and again after rotating 360° -> 0°)
//   to paint Tab A's cached sheet while the Pages panel (keyed by pdfDoc object
//   identity) showed Tab B's real sheet (Survey #1878).
//
// Instant page-view wrappers (utils/pageViewDocument.js) unwrap to the same
// base PDFDocumentProxy via `getPageViewBase(pdf)`, so page rotations and
// reorders within a single tab still share that tab's cache namespace.
import { getPageViewBase, pageViewKey } from './pageViewDocument.js';
import { uniformLineWeightKeySuffix } from './pdfLineWeight.js';

const baseDocIds = new WeakMap();
let nextBaseDocId = 0;

/**
 * Unique, delimiter-terminated prefix for all raster/thumb entries belonging to
 * `pdf`'s underlying base PDFDocumentProxy (across both normal and uniform
 * line-weight looks). Safe for `key.startsWith(...)` eviction: `doc:1|` never
 * matches `doc:10|`.
 */
export function rasterDocBasePrefix(pdf) {
  const base = getPageViewBase(pdf);
  if (!base || typeof base !== 'object') return 'doc:0|';
  let id = baseDocIds.get(base);
  if (!id) {
    nextBaseDocId += 1;
    id = `doc:${nextBaseDocId}|`;
    baseDocIds.set(base, id);
  }
  return id;
}

/**
 * Full raster-cache namespace for `pdf` in the current line-weight look.
 */
export function rasterDocKey(pdf, lineWeightSuffix = uniformLineWeightKeySuffix()) {
  return `${rasterDocBasePrefix(pdf)}${lineWeightSuffix || ''}`;
}

/**
 * Full cache key for one rendered page of `pdf` at viewer `rotation`.
 */
export function rasterPageId(pdf, pageIndex, rotation = 0, lineWeightSuffix = uniformLineWeightKeySuffix()) {
  return `${rasterDocKey(pdf, lineWeightSuffix)}:${pageViewKey(pdf, pageIndex)}:r${rotation}`;
}
