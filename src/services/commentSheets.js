// The pages an open document shows now, for its comments (rules:
// utils/commentSheets.js). The viewer publishes them; every reader of the
// comments (useMarkComments, the CSV export) places the rows by them.
import { useSyncExternalStore } from 'react';
import { placeComments, savedPlace } from '../utils/commentSheets.js';

const EMPTY = Object.freeze({ keys: null, turns: null, settled: false, canComment: false, canEdit: false });
const states = new Map(); // documentId -> { keys, turns, settled, canComment, canEdit }
const seenByDocument = new Map(); // documentId -> Map(comment id -> sheet key)
const pinTurnsByDocument = new Map(); // documentId -> Map (`seen` in utils/pinTurns.js)
const rowsByDocument = new Map(); // documentId -> the rows last loaded
const movesByDocument = new Map(); // documentId -> { id: { from, page } } (placeComments)
const listeners = new Set();

export const getCommentSheets = (documentId) => states.get(documentId) || EMPTY;

/** `keys`: commentSheetKeys of the pages shown; `turns`: how they are turned (pageViewTurns); `settled` once the saved page list is on screen. */
export function setCommentSheets(documentId, next) {
  if (!documentId) return;
  const now = getCommentSheets(documentId);
  if (JSON.stringify(now) === JSON.stringify(next || EMPTY)) return;
  if (next) states.set(documentId, next);
  else { states.delete(documentId); seenByDocument.delete(documentId); pinTurnsByDocument.delete(documentId); rowsByDocument.delete(documentId); movesByDocument.delete(documentId); }
  for (const listener of listeners) listener();
}

export function seenCommentSheets(documentId) {
  if (!seenByDocument.has(documentId)) seenByDocument.set(documentId, new Map());
  return seenByDocument.get(documentId);
}

export function seenPinTurns(documentId) {
  if (!pinTurnsByDocument.has(documentId)) pinTurnsByDocument.set(documentId, new Map());
  return pinTurnsByDocument.get(documentId);
}

export const setCommentRows = (documentId, comments) => { if (documentId) rowsByDocument.set(documentId, comments || []); };
/** { id: { pageNumber } } of the comments that show, for a page change (transformPageState). */
export function shownCommentPages(documentId) {
  const { keys } = getCommentSheets(documentId);
  return Object.fromEntries(placeComments(rowsByDocument.get(documentId), keys, seenByDocument.get(documentId), movesByDocument.get(documentId))
    .map((c) => [c.id, { pageNumber: c.pageNumber }]));
}

/** Page changes on a document without a page list: { id: page, 0 = gone }. */
export function moveCommentPages(documentId, pages) {
  const rows = new Map((rowsByDocument.get(documentId) || []).map((c) => [c.id, c]));
  const next = { ...movesByDocument.get(documentId) };
  for (const [id, page] of Object.entries(pages)) if (rows.has(id)) next[id] = { from: savedPlace(rows.get(id)), page };
  movesByDocument.set(documentId, next);
  states.set(documentId, { ...getCommentSheets(documentId) });
  for (const listener of listeners) listener();
}
export const commentMoves = (documentId) => movesByDocument.get(documentId) || null;

/** Rows read once (an export), placed as the open document shows them. */
export const placeDocumentComments = (documentId, comments) => (
  placeComments(comments, getCommentSheets(documentId).keys, seenByDocument.get(documentId), movesByDocument.get(documentId))
);

const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
export const useCommentSheets = (documentId) => useSyncExternalStore(
  subscribe,
  () => getCommentSheets(documentId),
  () => EMPTY,
);
