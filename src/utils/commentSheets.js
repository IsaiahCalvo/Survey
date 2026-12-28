// Comments stay with their sheet when pages are added, moved or deleted.
//
// A comment row carries its sheet's key (mark_comments.sheet_key): the first
// part of the hash of the PDF the page list was made over, then the sheet's
// own key in that list (sheetKeys in utils/pageRecordsMarkSheets.js). It is
// shown on whatever page that sheet has now, and not at all while the sheet
// is deleted. page_number is the fallback: rows from older apps, and a
// document whose pages have no list.
import { identifyPageRecords } from './pageRecords.js';
import { sheetKeys } from './pageRecordsMarkSheets.js';

/** The keys of the pages shown, in order, or null when there is no list to go by. */
export function commentSheetKeys(pages, sha) {
  if (!sha || !Array.isArray(pages) || !pages.length) return null;
  const base = String(sha).slice(0, 16);
  return sheetKeys(identifyPageRecords(pages)).map((key) => `${base}|${key}`);
}

const baseOf = (key) => String(key || '').split('|', 1)[0];

/** The comment's own key when it was made over the PDF these keys are for. */
export function usableSheetKey(comment, keys) {
  return comment?.sheetKey && keys?.length && baseOf(comment.sheetKey) === baseOf(keys[0]) ? comment.sheetKey : null;
}

/** The page the row itself names (0 = on a deleted page). */
export const savedPlace = (c) => (c.sheetGone ? 0 : (c.savedPage ?? c.pageNumber));

/**
 * The comments as the pages are now: each on its sheet's page, those on a
 * deleted sheet left out. `seen` (Map id -> key) names the sheet of a
 * comment that has no key yet, from when this window first saw it. `moves`
 * ({ id: { from, page } }, page 0 = gone) are page changes this window made
 * without a page list, until the row itself says so.
 */
export function placeComments(comments, keys, seen = null, moves = null) {
  const list = comments || [];
  const pageOf = new Map((keys || []).map((key, index) => [key, index + 1]));
  const roots = new Map();
  const pageFor = (c) => {
    const key = usableSheetKey(c, keys) || (keys && seen?.get(c.id)) || null;
    if (key) return pageOf.get(key) ?? null;
    const move = moves?.[c.id];
    if (move && move.from === savedPlace(c)) return move.page || null;
    return c.sheetGone ? null : (c.savedPage ?? c.pageNumber);
  };
  for (const c of list) if (!c.threadId) roots.set(c.id, pageFor(c));
  const out = [];
  for (const c of list) {
    // A reply is where its thread is.
    const page = c.threadId && roots.has(c.threadId) ? roots.get(c.threadId) : pageFor(c);
    if (page == null) continue;
    out.push(page === c.pageNumber ? c : { ...c, pageNumber: page });
  }
  return out;
}

/** Name the sheet of each comment that has none, by the page it is on now. */
export function noteCommentSheets(comments, keys, seen) {
  if (!keys?.length) return;
  const byId = new Map((comments || []).map((c) => [c.id, c]));
  for (const c of comments || []) {
    const root = (c.threadId && byId.get(c.threadId)) || c;
    if (usableSheetKey(c, keys) || seen.has(c.id) || root.sheetGone) continue;
    const key = usableSheetKey(root, keys) || seen.get(root.id) || keys[(root.savedPage ?? root.pageNumber) - 1];
    if (key) seen.set(c.id, key);
  }
}

/** What the database does not know yet: { keys: { id: key }, moved }. */
export function commentSheetChanges(comments, keys, seen) {
  const missing = {};
  let moved = false;
  if (!keys?.length) return { keys: missing, moved };
  const pageOf = new Map(keys.map((key, index) => [key, index + 1]));
  for (const c of comments || []) {
    const own = usableSheetKey(c, keys);
    if (!own && seen.has(c.id)) missing[c.id] = seen.get(c.id);
    const page = pageOf.get(own || seen.get(c.id));
    if (!own && !seen.has(c.id)) continue;
    if (page ? (c.sheetGone || page !== c.savedPage) : !c.sheetGone) moved = true;
  }
  return { keys: missing, moved };
}

/** { comment id: page number, 0 = gone } for the comments whose page changed. */
export function commentPageMoves(before, after) {
  const moves = {};
  for (const id of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    const was = before?.[id]?.pageNumber ?? null;
    const now = after?.[id]?.pageNumber ?? null;
    if (was !== now) moves[id] = now || 0;
  }
  return moves;
}
