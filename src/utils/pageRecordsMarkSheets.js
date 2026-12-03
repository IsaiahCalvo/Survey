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
// meanwhile, the sheet is put back where it was (a page change, so every
// other page's marks shift with it), then the mark moves onto it: a page
// delete never takes a mark its maker had not seen.

const STORAGE_PREFIX = 'survey.markSheets.v1:';
const MAX_NOTES = 500;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** One key per sheet: `s:<base page>:<copy>` or `b:<blank number>`. */
export function sheetKeys(pages) {
  const seen = new Map();
  let blanks = 0;
  return (pages || []).map((record) => {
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
});

/** The note for a mark drawn on page `pageNumber` of `pages`, or null. */
export function sheetNote(pages, pageNumber, now = Date.now()) {
  const index = Number(pageNumber) - 1;
  if (!Array.isArray(pages) || !Number.isInteger(index) || index < 0 || index >= pages.length) return null;
  const keys = sheetKeys(pages);
  return {
    key: keys[index],
    record: cleanRecord(pages[index]),
    after: index > 0 ? keys[index - 1] : null,
    index,
    at: now,
  };
}

/** Where each mark id is now: { id: page number }. */
function markPages(byPage) {
  const where = new Map();
  for (const [page, value] of Object.entries(byPage || {})) {
    for (const obj of Array.isArray(value?.objects) ? value.objects : []) {
      const id = obj?.data?.id;
      if (id) where.set(id, Number(page));
    }
  }
  return where;
}

/**
 * What to do with the noted marks over `pages`:
 *   restores: [{ afterPage, record }] deleted sheets that hold a noted
 *             mark, to put back in this order (each afterPage counts the
 *             ones before it); run them first, then plan again,
 *   pages:    the list once they are back (same array when none),
 *   moves:    { id: { from, to } } page numbers, only when nothing needs
 *             putting back,
 *   notes:    the notes still worth keeping (marks gone are dropped).
 */
export function planSheetFixes({ pages, byPage, notes }) {
  const where = markPages(byPage);
  const kept = {};
  for (const [id, note] of Object.entries(notes || {})) {
    if (note?.key && where.has(id)) kept[id] = note;
  }
  let list = Array.isArray(pages) ? pages : [];
  const restores = [];
  let keys = sheetKeys(list);
  // Deleted sheets that hold a noted mark go back where they were, oldest
  // place first so later ones land after the earlier ones.
  const missing = new Map();
  for (const note of Object.values(kept)) {
    if (!keys.includes(note.key) && !missing.has(note.key)) missing.set(note.key, note);
  }
  const order = [...missing.values()].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  for (const note of order) {
    // Only base pages can be told apart once gone; a blank page's number
    // shifts with every blank before it, so it is not put back by guess.
    if (!note.key.startsWith('s:')) continue;
    const afterIndex = note.after ? keys.indexOf(note.after) : -1;
    const at = afterIndex >= 0 ? afterIndex + 1 : Math.min(note.index ?? 0, list.length);
    list = [...list.slice(0, at), cleanRecord(note.record), ...list.slice(at)];
    keys = sheetKeys(list);
    if (!keys.includes(note.key)) {
      // A later copy of the same base page: the key names another copy now.
      list = [...list.slice(0, at), ...list.slice(at + 1)];
      keys = sheetKeys(list);
      continue;
    }
    restores.push({ afterPage: at, record: cleanRecord(note.record) });
  }
  if (restores.length) return { restores, pages: list, moves: {}, notes: kept };
  const moves = {};
  for (const [id, note] of Object.entries(kept)) {
    const from = where.get(id);
    if (keys[from - 1] === note.key) continue;
    const target = keys.indexOf(note.key);
    if (target < 0) continue;
    moves[id] = { from, to: target + 1 };
  }
  return { restores, pages, moves, notes: kept };
}

/** { [page]: objects } for each page the moves change (targets first). */
export function sheetMoveSaves(byPage, moves) {
  const ids = new Set(Object.keys(moves || {}));
  if (!ids.size) return [];
  const gain = {};
  const lose = {};
  for (const [page, value] of Object.entries(byPage || {})) {
    for (const obj of Array.isArray(value?.objects) ? value.objects : []) {
      const move = ids.has(obj?.data?.id) ? moves[obj.data.id] : null;
      if (!move) continue;
      (gain[move.to] ||= []).push(obj);
      lose[page] = true;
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
