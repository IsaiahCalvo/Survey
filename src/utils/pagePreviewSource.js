// Which file a page on screen comes from, and which page of it: what the page
// drawing workers draw, and what a kept preview is filed under.
import { getPageViewBase, pageViewEntry } from './pageViewDocument.js';

/**
 * { doc, page, rot } for the page at `index` (0-based), or null when it is not
 * a file's own page (blank paper, a photo). `doc` is the pdf.js document of
 * the file, `rot` the turn the viewer adds to the page's own. A document made
 * of several files (Walkthru's floors) answers for itself, with
 * `previewSourceAt(pageNumber)`.
 */
export function pagePreviewSource(pdf, index) {
  if (typeof pdf?.previewSourceAt === 'function') return pdf.previewSourceAt(index + 1) || null;
  const entry = pageViewEntry(pdf, index + 1);
  if (!entry || entry.blank) return null;
  return { doc: getPageViewBase(pdf), page: entry.src, rot: entry.rot || 0 };
}

/** The key a page's preview is kept under on the device, within its file. */
export function previewStoreKey(source, rotation = 0) {
  return `${source.page - 1}${source.rot ? `r${source.rot}` : ''}:r${rotation}`;
}
