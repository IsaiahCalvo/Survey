// Pages as records (Nightly flag 'page-records';
// /mnt/project-files/drawboard-trial/file-model/page-records-plan.md).
//
// Drawboard never rewrites the PDF when pages change: each page is a record
// and the PDF is built only when it leaves the app. With this flag Survey
// does the same. A move, delete, turn, duplicate, paste or blank page writes
// the page list into the shared document (meta key PAGE_RECORDS_META_KEY) in
// the same step as the marks' page remap. The stored PDF (the "base") never
// changes, so other windows follow live, nothing waits on an upload, and a
// page change made offline rides the device copy like any mark.
//
// A record is the page view entry of utils/pageViewDocument.js:
//   { src, rot, blank }  src: page number in the base PDF (null for a blank),
//                        rot: extra turn on top of that page's own rotation,
//                        blank: { width, height, paper? } for an added
//                        blank page; `paper` is its paper template id
//                        (Nightly 'page-templates'), drawn on screen and in
//                        the built PDF by utils/blankPagePaper.js.
// The list is only used over the bytes it was made for: `base.sha` must be
// the loaded file's content hash.

export const PAGE_RECORDS_FLAG = 'page-records';
export const PAGE_RECORDS_META_KEY = 'pageRecords';

const normRotation = (value) => ((Number(value) % 360) + 360) % 360;
// A paper template id; an unknown one is kept and simply draws no lines.
const paperId = (value) => (typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(value) ? value : null);

function normalizeRecord(record) {
  if (!record || typeof record !== 'object') return null;
  const rot = normRotation(record.rot || 0);
  if (rot % 90 !== 0) return null;
  const identity = typeof record.sheetId === 'string' && record.sheetId
    ? { sheetId: record.sheetId } : {};
  if (record.blank) {
    const width = Number(record.blank.width);
    const height = Number(record.blank.height);
    if (!(width > 0) || !(height > 0)) return null;
    const paper = paperId(record.blank.paper);
    return { src: null, rot, blank: paper ? { width, height, paper } : { width, height }, ...identity };
  }
  const src = Number(record.src);
  if (!Number.isInteger(src) || src < 1) return null;
  return { src, rot, blank: null, ...identity };
}

/** The records a value holds, or null when it is not a usable list. */
export function normalizePageRecords(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.pages) || value.pages.length === 0) return null;
  const sha = typeof value.base?.sha === 'string' && value.base.sha ? value.base.sha : null;
  if (!sha) return null;
  const pages = [];
  for (const record of value.pages) {
    const next = normalizeRecord(record);
    if (!next) return null;
    pages.push(next);
  }
  return {
    writer: value.writer ? String(value.writer) : null,
    base: { sha, path: typeof value.base?.path === 'string' ? value.base.path : null },
    pages,
    at: Number.isFinite(Number(value.at)) && value.at != null ? Number(value.at) : null,
    rev: typeof value.rev === 'string' && value.rev ? value.rev : null,
    parent: typeof value.parent === 'string' && value.parent ? value.parent : null,
  };
}

/**
 * `rev` names this list; `parent` names the list it was made from (#1995).
 * Two lists with the same parent were made at the same time on two devices:
 * the shared document keeps only one of them, and the device whose list was
 * dropped merges its change back in (mergeConcurrentPageRecords).
 */
export function pageRecordsValue({ writer, sha, path = null, pages, at = Date.now(), rev = null, parent = null }) {
  const value = {
    writer: String(writer),
    base: { sha: String(sha), path: path || null },
    pages: (pages || []).map((record) => normalizeRecord(record)).filter(Boolean),
    at,
  };
  if (rev) value.rev = String(rev);
  if (parent) value.parent = String(parent);
  return value;
}

export function legacySheetId(record, occurrence) {
  if (record.blank) return `legacy:blank:${occurrence}`;
  return occurrence ? `legacy:copy:${record.src}:${occurrence}` : null;
}

// Give old lists stable ids before the first edit. Original PDF pages keep
// their source number. Blanks and extra copies need their own identity.
export function identifyPageRecords(pages) {
  const used = new Set(pages.map((record) => record?.sheetId).filter(Boolean));
  const sources = new Map();
  let blanks = 0;
  return pages.map((record) => {
    if (!record || record.sheetId) return record;
    let occurrence = record.blank ? blanks : (sources.get(record.src) || 0);
    let id = legacySheetId(record, occurrence);
    while (used.has(id)) {
      occurrence += 1;
      id = legacySheetId(record, occurrence);
    }
    if (record.blank) blanks = occurrence + 1;
    else sources.set(record.src, occurrence + 1);
    return id ? { ...record, sheetId: id } : record;
  });
}

/** A fresh list name. */
export function newPageRecordsRev() {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid || `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

const sameSlot = (a, b) => Boolean(a && b)
  && a.sheetId === b.sheetId
  && (a.blank ? Boolean(b.blank) && a.blank.width === b.blank.width && a.blank.height === b.blank.height
    && (a.blank.paper || null) === (b.blank.paper || null)
    : !b.blank && a.src === b.src);
const sameRecord = (a, b) => sameSlot(a, b) && normRotation(a.rot || 0) === normRotation(b.rot || 0);
const sameList = (a, b) => a.length === b.length && a.every((record, index) => sameRecord(record, b[index]));
const sheetIdentity = (record) => record.sheetId ? `id:${record.sheetId}`
  : record.blank ? `b:${JSON.stringify(record.blank)}` : `s:${record.src}`;

function appendDistinctSheets(parent, kept, appended) {
  const known = new Set(kept.map(sheetIdentity));
  const oldSources = new Set(parent.map(sheetIdentity));
  // Untagged blanks can be identical. Match only occurrences newly added
  // by both edits, leaving any blanks inherited from the parent alone.
  const addedBlanks = new Map();
  for (const pages of [parent, kept]) {
    const change = pages === parent ? -1 : 1;
    for (const record of pages) {
      if (!record.blank || record.sheetId) continue;
      const id = sheetIdentity(record);
      addedBlanks.set(id, (addedBlanks.get(id) || 0) + change);
    }
  }
  return [...kept, ...appended.filter((record) => {
    const id = sheetIdentity(record);
    if (!record.sheetId && record.blank) {
      const overlap = addedBlanks.get(id) || 0;
      if (overlap <= 0) return true;
      addedBlanks.set(id, overlap - 1);
      return false;
    }
    // An untagged source from the parent could be an extra copy.
    return !known.has(id) || (!record.sheetId && oldSources.has(id));
  })];
}
// Only pages added at the end; the pages before them untouched.
const addsAtEndOnly = (from, to) => to.length > from.length && from.every((record, index) => sameRecord(record, to[index]));
// The same page in every slot; only turns changed.
const turnsOnly = (from, to) => to.length === from.length && from.every((record, index) => sameSlot(record, to[index]));

/**
 * Two devices changed the page list at the same time, both from `parent`.
 * The shared document kept `theirs` and dropped `mine`. Marks are kept by
 * page number and each device already moved its own marks for its own
 * change, so the two changes merge only when neither moves a page the
 * other's marks count on:
 *   - one side only added pages at the end, and the other kept the page
 *     count: the other's list, then the added pages;
 *   - both only turned pages, never the same page two ways.
 * Returns { pages } (the merged list, to save over `theirs`), { same: true }
 * when both made the same list, or { conflict: true } when the changes can't
 * be merged safely (the caller says so; `theirs` stays).
 */
export function mergeConcurrentPageRecords({ parent, mine, theirs } = {}) {
  const norm = (list) => (Array.isArray(list) ? list.map(normalizeRecord) : null);
  const P = norm(parent);
  const M = norm(mine);
  const T = norm(theirs);
  if (!P || !M || !T || [P, M, T].some((list) => list.some((record) => !record))) return { conflict: true };
  if (sameList(M, T)) return { same: true };
  if (sameList(M, P)) return { same: true };
  if (sameList(T, P)) return { pages: M };
  if (addsAtEndOnly(P, T) && M.length === P.length) {
    return { pages: appendDistinctSheets(P, M, T.slice(P.length)) };
  }
  if (addsAtEndOnly(P, M) && T.length === P.length) {
    const pages = appendDistinctSheets(P, T, M.slice(P.length));
    return pages.length === T.length ? { same: true } : { pages };
  }
  if (turnsOnly(P, M) && turnsOnly(P, T)) {
    const pages = [];
    for (let index = 0; index < P.length; index += 1) {
      const was = normRotation(P[index].rot || 0);
      const a = normRotation(M[index].rot || 0);
      const b = normRotation(T[index].rot || 0);
      if (a !== was && b !== was && a !== b) return { conflict: true };
      pages.push(a !== was ? M[index] : T[index]);
    }
    return { pages };
  }
  return { conflict: true };
}

/** The content hash the records are kept against for this file, or null. */
export function pageRecordsBaseSha(file) {
  const sha = file?.contentSha256 || file?.content_sha256 || null;
  return typeof sha === 'string' && sha ? sha : null;
}

/** True when `value` is a list made for these bytes (`sha`) and fits a PDF of `baseCount` pages. */
export function pageRecordsFitBase(value, sha, baseCount = Infinity) {
  const records = normalizePageRecords(value);
  if (!records || !sha || records.base.sha !== sha) return false;
  return records.pages.every((record) => record.blank || record.src <= baseCount);
}

/** True when the list shows the base PDF exactly as stored (n pages, in order, unturned). */
export function isIdentityPageRecords(pages, baseCount) {
  if (!Array.isArray(pages) || pages.length !== baseCount) return false;
  return pages.every((record, index) => !record.blank && record.src === index + 1 && !normRotation(record.rot || 0));
}

/**
 * The page operations (utils/pdfPageMutation.js) that turn the base PDF of
 * `baseCount` pages into `pages`: run them with mutatePdfPagesBatch on the
 * base bytes to build the PDF that leaves the app (download, export, print).
 * Pages that stay keep their own page object (links, form fields and
 * bookmarks into them still work); a page shown twice and an added blank
 * page are 'restore' steps, which copy from `baseBytes` (the caller adds it
 * when `needsBaseBytes`). A page duplicated in Survey leaves without the marks
 * the file has on it: they are marks of Survey's own there.
 */
export function pageRecordsToOperations(pages, baseCount) {
  const target = (pages || []).map(normalizeRecord);
  if (target.length === 0 || target.some((record) => !record)) throw new Error('The page list is not valid.');
  const count = Number(baseCount);
  if (!Number.isInteger(count) || count < 1) throw new Error('The base PDF has no pages.');
  if (target.some((record) => !record.blank && record.src > count)) throw new Error('The page list names a page the PDF does not have.');
  const operations = [];
  const current = Array.from({ length: count }, (_, index) => ({ src: index + 1, rot: 0, blank: null }));
  // 1. Pages the list no longer shows go first (last to first), keeping one
  // page so the PDF is never empty; it is trimmed at the end.
  const used = new Set(target.filter((record) => !record.blank).map((record) => record.src));
  for (let index = current.length - 1; index >= 0; index -= 1) {
    if (used.has(current[index].src) || current.length === 1) continue;
    operations.push({ type: 'delete', page: index + 1 });
    current.splice(index, 1);
  }
  // 2. Each slot in order: move the page there (or add a copy / a blank),
  // then turn it to the list's turn.
  const placed = new Set();
  target.forEach((record, index) => {
    if (record.blank) {
      operations.push({ type: 'restore', afterPage: index, entry: { src: null, rot: record.rot, blank: { ...record.blank } } });
      current.splice(index, 0, { src: null, rot: record.rot, blank: record.blank });
      return;
    }
    let from = -1;
    if (!placed.has(record.src)) {
      for (let j = index; j < current.length; j += 1) {
        if (!current[j].blank && current[j].src === record.src && !current[j].placed) { from = j; break; }
      }
    }
    if (from < 0) {
      operations.push({ type: 'restore', afterPage: index, entry: { src: record.src, rot: record.rot, blank: null, ...(record.sheetId ? { copy: true } : {}) } });
      current.splice(index, 0, { src: record.src, rot: record.rot, blank: null, placed: true });
      return;
    }
    if (from !== index) {
      operations.push({ type: 'move', from: from + 1, to: index + 1 });
      const [moved] = current.splice(from, 1);
      current.splice(index, 0, moved);
    }
    current[index].placed = true;
    placed.add(record.src);
    const delta = normRotation(record.rot - current[index].rot);
    if (delta) {
      operations.push({ type: 'rotate', page: index + 1, delta });
      current[index].rot = record.rot;
    }
    // Only a duplicated page has a name of its own; its marks are Survey's.
    if (record.sheetId) operations.push({ type: 'copy-only', page: index + 1 });
  });
  // 3. Anything left after the list (the page kept so the PDF was never empty).
  for (let index = current.length - 1; index >= target.length; index -= 1) {
    operations.push({ type: 'delete', page: index + 1 });
  }
  return {
    operations,
    needsBaseBytes: operations.some((operation) => operation.type === 'restore' && !operation.entry.blank),
  };
}

/**
 * A page list arrived from the shared document (#1995). `shared` is the last
 * list this window took from it ({ rev, pages }); `mine` is what this window
 * saved since ({ revs: Map(rev -> pages), last }). Returns:
 *   { ignore: true }  this window's own list coming back;
 *   { pages, merged, conflict, shared, mine }  the list to show (merged:
 *   save it, since it carries this window's change on top of theirs;
 *   conflict: the two changes clash and theirs was kept), and the new state.
 */
export function resolveIncomingPageRecords({ value, shared, mine, initial = false } = {}) {
  const records = normalizePageRecords(value);
  if (!records) return null;
  const { pages: incoming, rev, parent } = records;
  if (rev && mine?.revs?.has(rev)) return { ignore: true };
  const pending = mine?.last ? mine.revs.get(mine.last) : null;
  let merged = null;
  let conflict = false;
  // Another device changed the pages from an older list than this window's
  // latest, and the shared document kept theirs: merge this window's change
  // back in, or say they clash.
  if (!initial && pending && parent !== mine.last) {
    const from = (parent && mine.revs.get(parent)) || shared?.pages || null;
    const result = mergeConcurrentPageRecords({ parent: from, mine: pending, theirs: incoming });
    if (result.pages) merged = result.pages;
    conflict = Boolean(result.conflict);
  }
  return {
    pages: merged || incoming,
    merged: Boolean(merged),
    conflict,
    shared: { rev, pages: incoming },
    mine: { revs: new Map(), last: null },
  };
}
