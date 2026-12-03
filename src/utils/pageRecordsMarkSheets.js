import { remapPageFields } from './pageAnnotationReindex.js';

// Marks stay with their sheet when another device changes the pages
// (#2044, the open half of #1995; Nightly 'page-records').
//
// Marks are stored by page number. A page change moves every mark the
// device making it knows about, in the same step. A mark this device drew
// that the other device had not seen yet (drawn offline, or in the moment
// before its change arrived) keeps its old number, so it showed on the
// wrong sheet, or on no sheet when its number no longer existed.
//
// So this device notes, for each mark it draws, which sheet it was drawn on
// (the base page and which copy of it, or which blank page). The note is
// kept on this device only (localStorage), so it survives a reload while
// offline. When a page list arrives, a noted mark whose number now points at
// another sheet moves to wherever its sheet is. If its sheet was deleted
// meanwhile, the sheet is added at the end and the mark moves onto it.
// Appending leaves other marks in place if this restore loses a page-list
// conflict to another device, and the missing sheet can then be retried.

const STORAGE_PREFIX = 'survey.markSheets.v2:';
const MAX_NOTES = 500;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** Stable ids for copies and blanks; the original is keyed by its PDF source. */
export function sheetKeys(pages) {
  const seen = new Map();
  let blanks = 0;
  return (pages || []).map((record) => {
    if (record?.sheetId) return `id:${record.sheetId}`;
    if (!record || record.blank || record.src == null) {
      const key = `b:${blanks}`;
      blanks += 1;
      return key;
    }
    const copy = seen.get(record.src) || 0;
    seen.set(record.src, copy + 1);
    return `s:${record.src}:${copy}`;
  });
}

const cleanRecord = (record) => ({
  src: record?.blank ? null : record?.src ?? null,
  rot: Number(record?.rot) || 0,
  blank: record?.blank ? { ...record.blank } : null,
  ...(record?.sheetId ? { sheetId: record.sheetId } : {}),
});

/** The note for a mark drawn on page `pageNumber` of `pages`, or null. */
export function sheetNote(pages, pageNumber, now = Date.now()) {
  const index = Number(pageNumber) - 1;
  if (!Array.isArray(pages) || !Number.isInteger(index) || index < 0 || index >= pages.length) return null;
  const keys = sheetKeys(pages);
  return {
    key: keys[index],
    record: cleanRecord(pages[index]),
    at: now,
  };
}

// Include every copy so a repeated delivery can be reduced to one mark.
function markPages(byPage) {
  const where = new Map();
  for (const [page, value] of Object.entries(byPage || {})) {
    for (const obj of Array.isArray(value?.objects) ? value.objects : []) {
      const id = obj?.data?.id;
      if (id) {
        if (!where.has(id)) where.set(id, []);
        where.get(id).push(Number(page));
      }
    }
  }
  return where;
}

/**
 * Restore missing sheets in one page operation, then plan again from the
 * remapped marks. A temporarily missing mark may still arrive from sync.
 */
export function planSheetFixes({ pages, byPage, notes }) {
  const where = markPages(byPage);
  const kept = Object.fromEntries(Object.entries(notes || {}).filter(([, note]) => note?.key));
  const list = Array.isArray(pages) ? pages : [];
  const restores = [];
  const keys = sheetKeys(list);
  const present = new Set(keys);
  const missing = new Map();
  for (const [id, note] of Object.entries(kept)) {
    if (where.has(id) && !present.has(note.key) && !missing.has(note.key)) {
      missing.set(note.key, note);
    }
  }
  for (const note of missing.values()) {
    const record = cleanRecord(note.record);
    // Legacy ordinal-only blanks and copies have no stable identity.
    if ((!record.blank && !Number.isInteger(record.src)) || sheetKeys([record])[0] !== note.key) continue;
    restores.push({ afterPage: list.length + restores.length, record });
  }
  if (restores.length) {
    return { restores, pages: [...list, ...restores.map(({ record }) => record)], moves: {}, notes: kept };
  }
  const moves = {};
  const targetPages = new Map(keys.map((key, index) => [key, index + 1]));
  for (const [id, note] of Object.entries(kept)) {
    const locations = where.get(id);
    if (!locations) continue;
    const target = targetPages.get(note.key);
    if (!target || (locations.length === 1 && locations[0] === target)) continue;
    moves[id] = { from: locations.includes(target) ? target : locations[0], to: target };
  }
  return { restores, pages, moves, notes: kept };
}

/** { [page]: objects } for each page the moves change (targets first). */
export function sheetMoveSaves(byPage, moves) {
  const ids = new Set(Object.keys(moves || {}));
  if (!ids.size) return [];
  const gain = {};
  const lose = {};
  const addedIds = new Set();
  for (const [page, value] of Object.entries(byPage || {})) {
    for (const obj of Array.isArray(value?.objects) ? value.objects : []) {
      const move = ids.has(obj?.data?.id) ? moves[obj.data.id] : null;
      if (!move) continue;
      lose[page] = true;
      if (Number(page) === move.from && !addedIds.has(obj.data.id)) {
        (gain[move.to] ||= []).push(remapPageFields(obj, () => move.to));
        addedIds.add(obj.data.id);
      }
    }
  }
  const objectsOf = (page) => (Array.isArray(byPage?.[page]?.objects) ? byPage[page].objects : []);
  const out = [];
  for (const [page, added] of Object.entries(gain)) {
    out.push({ page: Number(page), objects: [...objectsOf(page).filter((obj) => !ids.has(obj?.data?.id)), ...added] });
  }
  for (const page of Object.keys(lose)) {
    if (gain[page]) continue;
    out.push({ page: Number(page), objects: objectsOf(page).filter((obj) => !ids.has(obj?.data?.id)) });
  }
  return out;
}

export function applySheetMoveSaves(byPage, moves) {
  const fixes = sheetMoveSaves(byPage, moves);
  if (!fixes.length) return byPage;
  const next = { ...byPage };
  for (const { page, objects } of fixes) next[page] = { ...byPage[page], objects };
  return next;
}

const storageOf = (storage) => {
  if (storage) return storage;
  try { return globalThis.localStorage || null; } catch { return null; }
};

/** This device's notes for a document. */
export function readSheetNotes(documentId, { storage = null, now = Date.now() } = {}) {
  const store = storageOf(storage);
  if (!store || !documentId) return {};
  try {
    const value = JSON.parse(store.getItem(STORAGE_PREFIX + documentId) || '{}');
    const out = {};
    for (const [id, note] of Object.entries(value || {})) {
      if (note?.key && now - (Number(note.at) || 0) < MAX_AGE_MS) out[id] = note;
    }
    return out;
  } catch {
    return {};
  }
}

export function writeSheetNotes(documentId, notes, { storage = null } = {}) {
  const store = storageOf(storage);
  if (!store || !documentId) return;
  const entries = Object.entries(notes || {}).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, MAX_NOTES);
  try {
    if (!entries.length) store.removeItem(STORAGE_PREFIX + documentId);
    else store.setItem(STORAGE_PREFIX + documentId, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Storage full or blocked: the notes are a help, not the marks.
  }
}
