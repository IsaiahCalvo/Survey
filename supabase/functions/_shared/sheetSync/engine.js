// The live sheet sync's merge: one round compares a spreadsheet with the
// survey's markers and the values both sides last agreed on (the baseline),
// and says what to write where. It is provider-neutral: Google Sheets and
// Microsoft 365 workbooks feed it the same grid and apply its plan.
//
// Rules (the same as the Excel sync, /mnt/project-files/excel-sync/audit.md):
//   * merge cell by cell: a cell changed on one side only takes that side;
//     different cells changed on both sides both land;
//   * only a cell changed on BOTH sides to DIFFERENT values is a conflict; it
//     holds just that row's disputed cells until someone picks "Keep mine" or
//     "Use the sheet's", and the choice touches only those cells;
//   * a hidden, signed Row ID column ties a row to its marker (Row-ID tokens
//     from _shared/matcher); a row with no valid Row ID is a new item;
//   * a row deleted in the sheet never deletes a marker: it is listed so a
//     person can put it back; a marker deleted in the app removes its row only
//     when nobody changed that row in the sheet.
//
// Pure apart from crypto (fingerprints, Row-ID signing): no network, no
// database, so node tests run it as is.
import { canonicalizeCellValue, computeRowFingerprints } from '../matcher/rowFingerprint.js';
import { detectFieldConflicts } from '../matcher/excelConflictDetect.js';
import { generateRowIdToken, parseRowIdToken, verifyRowIdSignature } from '../matcher/rowIdToken.js';
import { buildMarkerRowValues } from '../markerRowValues.js';
import { checklistItemKind, dateAnswerOf, itemAnswerFor } from '../kitShape.js';
import { noteObjectOf } from '../surveyUndoApply.js';
import { TRACKING_STATUSES, columnIsEditable, isTextColumn, personCellName } from './layout.js';
import { isCellError } from './providers/contract.js';

const TRACKING_KEYS = ['status', 'assignee', 'due'];
const SCALAR_KEYS = ['changedBy', 'changedDate', 'item', 'entity', 'notes', ...TRACKING_KEYS];
// Changed By for a sheet edit when nobody can say who made it.
export const SHEET_EDITOR_UNKNOWN = 'Sheet';
const NUMBER_KINDS = new Set(['number', 'score', 'count']);
// New items one round brings in from the sheet. A pasted block of thousands
// of rows comes in over several rounds instead of one that runs out of time.
export const MAX_NEW_ROWS_PER_ROUND = 300;
// How far down a tab the header row is looked for (a title row typed above it).
const HEADER_SEARCH_ROWS = 10;
const TOTALS_LABEL = /^(grand\s+|sub-?\s*)?totals?\b|^(sum|count|average|avg)\s*:?$/i;
const TOTALS_ONLY = /^((grand\s+|sub-?\s*)?totals?|sum|count|average|avg)\s*:?$/i; // the whole cell is the label

// Row IDs already checked by this server instance: the same tokens come back
// every round, and an HMAC per row was a fifth of a big sheet's round.
const VERIFIED = new Set();

const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const isBlankCell = (c) => c == null || (!isCellError(c) && String(c).trim() === '');
const isBlankRow = (row) => !Array.isArray(row) || row.every(isBlankCell);

/** A cell as the text the app saves (10 -> "10", true -> "TRUE"). */
export function cellText(value) {
  if (value == null || isCellError(value)) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return String(value);
}

export const sameCell = (a, b) => (isCellError(a) || isCellError(b)
  ? isCellError(a) && isCellError(b) && a.error === b.error
  : canonicalizeCellValue(cellText(a)) === canonicalizeCellValue(cellText(b)));

// Field fingerprints: what the baseline keeps per cell, so it never stores the
// survey's text. A fast synchronous hash (cyrb53) of the canonical value: a
// round fingerprints every field of every row twice, and SHA-256 through
// WebCrypto made a 3,000-row sheet cost over 3 s of CPU, past the edge
// function's limit. Only equality matters; 53 bits make a missed change from a
// collision about one in 10^16. Baselines saved before this ("v1:<sha256>")
// are still compared in their own format until a round rewrites them.
const FP_PREFIX = 'f2:';
function cyrb53(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}
const printOf = (value) => `${FP_PREFIX}${cyrb53(canonicalizeCellValue(value))}`;

/** Per-field fingerprints of a record, in rowFingerprint's fieldFingerprints shape. */
export function fieldPrintsOf(rec) {
  const out = {};
  for (const k of SCALAR_KEYS) {
    // Tracking cells only on a layout that has them, so other links' baselines stay as small as before.
    if (rec?.[k] === undefined && TRACKING_KEYS.includes(k)) continue;
    out[k] = printOf(rec?.[k]);
  }
  out.answers = Object.fromEntries(Object.entries(rec?.answers || {}).map(([id, v]) => [String(id), printOf(v)]));
  return out;
}
const STAMP_KEYS = ['changedBy', 'changedDate'];
// A baseline value no cell can print: the agreed value is unknown, so both sides count as changed.
const OLDER_COPY_PRINT = 'f2:older-copy';
const isLegacyPrint = (fp) => typeof fp === 'string' && !fp.startsWith(FP_PREFIX);
const normLabel = (v) => cellText(v).trim().toLowerCase();
// A Changed Date cell as a day: "M/D/YYYY" as Survey writes it, or
// "YYYY-MM-DD" as a date cell reads. NaN for anything else.
function stampDay(v) {
  const t = cellText(v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (m) return Date.UTC(+m[3], +m[1] - 1, +m[2]);
  return NaN;
}
const sameStampDay = (cell, appText) => Number.isFinite(stampDay(cell)) && stampDay(cell) === stampDay(appText);
// The cell holds a day before the app's (or the app's can't be read).
function stampDayBefore(cell, appText) {
  const now = stampDay(appText);
  if (!Number.isFinite(now)) return true;
  const was = stampDay(cell);
  return Number.isFinite(was) && was < now;
}

const getField = (rec, key) => (key.startsWith('answer:') ? (rec.answers || {})[key.slice(7)] : rec[key]);
const setField = (rec, key, value) => {
  if (key.startsWith('answer:')) rec.answers = { ...(rec.answers || {}), [key.slice(7)]: value };
  else rec[key] = value;
};
const getFp = (fps, key) => (key.startsWith('answer:') ? (fps?.answers || {})[key.slice(7)] : fps?.[key]) ?? null;
const setFp = (fps, key, value) => {
  if (key.startsWith('answer:')) {
    fps.answers = { ...(fps.answers || {}) };
    if (value == null) delete fps.answers[key.slice(7)];
    else fps.answers[key.slice(7)] = value;
  } else if (value == null) delete fps[key];
  else fps[key] = value;
};

const fieldsOf = (fps) => [
  ...SCALAR_KEYS.filter((k) => fps?.[k] != null),
  ...Object.keys(fps?.answers || {}).map((id) => `answer:${id}`),
];

const checklistOfScope = (scope) => scope.columns.filter((c) => c.key.startsWith('answer:')).map((c) => c.item);

// Excel keeps at most 32,767 characters in a cell and cuts the rest (Sheets
// 50,000). The app's side is compared and written cut to one limit under
// both, so a longer note matches what the sheet holds instead of reading as
// a change every round; the app keeps its full text unless the cell is edited.
// Excel also ends a cell at a NUL character (text pasted from some PDFs), so
// NULs are left out the same way, or the rest would come back cut off.
export const MAX_CELL_CHARS = 32000;

// Excel on the web saves a typed cell seconds to over 2 minutes late. A PM's
// value typed just before Survey wrote that cell can land over Survey's write
// minutes later and read as a plain sheet edit, quietly replacing the field's newer value.
// Survey's own cell writes are remembered this long; a different value
// landing on one of them is held as a conflict instead. Excel only (the
// provider's savesLate): Google saves as the person types. 3 minutes, as the
// new-row window: real-Excel soaks (11-12) showed genuine later PM edits
// spread evenly over the window, so each minute cut is fewer needless holds,
// and the longest late save seen was a little over 2 minutes.
export const RECENT_WRITE_MS = 180_000;
const RECENT_WRITE_MAX = 2000;
const RECENT_APPENDS_MAX = 50;
// Fewest reshuffled cells in one column taken as that column sorted by itself.
const SHUFFLE_MIN = 4;
// Most cells inserted or deleted at once in one column that are put back.
const SHIFT_MAX = 20;
// Values in the order a sort leaves them, either way: numbers, then text
// (case and accents aside), then yes/no. Excel's sort also passes over
// hyphens and apostrophes ("D1 check" before "D-10 check", real Excel 11-14),
// so text is tried both with and without them. Blanks are skipped (sorts put
// them last either way); a long run may hold one odd pair per 10 cells.
const SORT_TEXT = new Intl.Collator('en', { sensitivity: 'base' });
const SORT_KEYS = [(t) => t, (t) => t.replace(/[-'\u2019]/g, '')];
function inSortOrder(values) {
  const filled = values.filter((v) => !isBlankCell(v));
  const allowed = Math.floor((filled.length - 1) / 10);
  const rank = (v) => (typeof v === 'number' ? 0 : typeof v === 'boolean' ? 2 : 1);
  return SORT_KEYS.some((key) => {
    const cmp = (a, b) => rank(a) - rank(b) || (typeof a === 'number' && typeof b === 'number' ? a - b : SORT_TEXT.compare(key(cellText(a)), key(cellText(b))));
    let up = 0; let down = 0;
    for (let i = 1; i < filled.length; i += 1) {
      const c = cmp(filled[i - 1], filled[i]);
      if (c > 0) up += 1;
      if (c < 0) down += 1;
    }
    return up <= allowed || down <= allowed;
  });
}
// A changed Row ID is taken as an item's own when they share this much of
// their text (4-letter runs) and no other item's comes this close.
const ROW_ID_MATCH_MIN = 0.7;
const ROW_ID_MATCH_MARGIN = 0.15;
// A PM typing a new item into the first empty row under the list, unsaved,
// while Survey appends a field tech's new item there (Graph still sees the
// row as empty): the PM's late save lands on the tech's row. A changed Item
// on a row Survey appended this recently is taken as that, not a rename.
export const NEW_ROW_TAKEOVER_MS = 180_000;
// Google saves on Enter, but a PM's cell editor open on that empty row when
// Survey appends there still commits over Survey's value. Only the editor's
// open time plus a round (15 to 30 s) apart, so a shorter window.
export const NEW_ROW_TAKEOVER_LIVE_MS = 60_000;
const isRowWatch = (key) => key.endsWith('|+row');
// Problems are rebuilt every round (a missing column says so again each
// time). Something that happened once (a row split, a Row ID put back)
// would show for one round, a few seconds, so it stays this long instead.
export const NOTICE_MS = 30 * 60_000;
const NOTICE_MAX = 20;
function noticesOf(saved, nowMs) {
  return (Array.isArray(saved) ? saved : [])
    .filter((n) => n && typeof n.message === 'string' && nowMs - Number(n.t) < NOTICE_MS)
    .slice(0, NOTICE_MAX);
}
// Undo in the sheet over a later app change (real Excel on the web 11-14: a
// PM typed a note, a tech then changed it, and the PM's Ctrl+Z four minutes
// later put back the note from before the PM's typing, over the tech's, with
// no warning). Each cell pulled from the sheet is remembered this long with
// the value it had before; the sheet going back to exactly that value after
// the app changed the cell is held as a choice instead of replacing it.
export const UNDO_WATCH_MS = 30 * 60_000;
const UNDO_WATCH_MAX = 2000;
function undoWatchOf(saved, nowMs) {
  return Object.fromEntries(Object.entries(saved || {})
    .filter(([, w]) => w && nowMs - Number(w.t) < UNDO_WATCH_MS)
    .sort((a, b) => Number(b[1].t) - Number(a[1].t))
    .slice(0, UNDO_WATCH_MAX));
}
function recentWritesOf(saved, nowMs) {
  const kept = Object.entries(saved || {})
    .filter(([, w]) => w && nowMs - Number(w.t) < RECENT_WRITE_MS)
    .sort((a, b) => Number(b[1].t) - Number(a[1].t))
    .slice(0, RECENT_WRITE_MAX);
  return Object.fromEntries(kept);
}
const fitCell = (v) => {
  if (typeof v !== 'string') return v;
  if (v.includes('\u0000')) v = v.replace(/\u0000/g, '');
  if (v.length <= MAX_CELL_CHARS) return v;
  const cut = v.slice(0, MAX_CELL_CHARS);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
};

// A marker's tracking ({ status, assigneeId, due }), always whole; the same
// rules as the app's readTracking (src/utils/markerTracking.js).
const STATUS_VALUES = new Set(TRACKING_STATUSES.map((s) => s.value));
const DAY = /^\d{4}-\d{2}-\d{2}$/;
function trackingOf(marker) {
  const raw = marker?.tracking && typeof marker.tracking === 'object' ? marker.tracking : {};
  return {
    status: STATUS_VALUES.has(raw.status) ? raw.status : 'open',
    assigneeId: typeof raw.assigneeId === 'string' && raw.assigneeId ? raw.assigneeId : null,
    due: typeof raw.due === 'string' && DAY.test(raw.due) ? raw.due : null,
  };
}
const FORMER_MEMBER = 'Former member';

/**
 * The row values the app shows for a marker, in rowFingerprint's record shape,
 * plus its tracking cells (`layout.people` names who it is assigned to).
 */
export function appRecordOf(marker, scope, layout = null) {
  const rec = buildMarkerRowValues({ marker, checklistItems: checklistOfScope(scope), moduleData: {}, timeZone: layout?.timeZone || null });
  if (layout?.tracking) {
    const t = trackingOf(marker);
    rec.status = TRACKING_STATUSES.find((s) => s.value === t.status).label;
    const person = t.assigneeId ? (layout.people || []).find((p) => p.id === t.assigneeId) : null;
    rec.assignee = t.assigneeId ? (person ? personCellName(person) : FORMER_MEMBER) : '';
    rec.due = t.due || '';
  }
  for (const k of Object.keys(rec)) rec[k] = fitCell(rec[k]);
  if (rec.answers) rec.answers = Object.fromEntries(Object.entries(rec.answers).map(([id, v]) => [id, fitCell(v)]));
  return rec;
}

/** The value written into a cell for a field of an app record. */
export function cellValueFor(scope, key, rec) {
  const text = getField(rec, key) ?? '';
  if (key.startsWith('answer:') && text !== '') {
    const col = scope.columns.find((c) => c.key === key);
    if (col && NUMBER_KINDS.has(checklistItemKind(col.item))) {
      const n = Number(text);
      if (Number.isFinite(n)) return n;
    }
  }
  return String(text);
}

const normHeader = (h) => cellText(h).trim().toLowerCase();

// Map a sheet's header row to the layout's columns. Headers are matched by
// text, ignoring case and outer spaces; repeated headers pair up in order. A
// column the template renamed since the last round is found by the header it
// had then (`remembered`), and listed in `renamed` so its header is updated.
function mapHeader(scope, headerRow, remembered = {}) {
  const claimed = new Set();
  const colOfKey = new Map();
  const renamed = [];
  const claim = (column, want) => {
    if (!want) return false;
    for (let i = 0; i < (headerRow || []).length; i += 1) {
      if (!claimed.has(i) && normHeader(headerRow[i]) === want) {
        claimed.add(i);
        colOfKey.set(column.key, i);
        return true;
      }
    }
    return false;
  };
  for (const column of scope.columns) claim(column, normHeader(column.header));
  for (const column of scope.columns) {
    if (colOfKey.has(column.key)) continue;
    const old = normHeader(remembered[column.key]);
    if (old && old !== normHeader(column.header) && claim(column, old)) renamed.push(column);
  }
  return { colOfKey, renamed };
}

// The header row: the first of the top rows that holds the Row ID header
// (or the one it had) and one more of the layout's headers. Row 0 when none
// does, so a tab with no Row ID column is reported, not guessed at.
function findHeaderRow(scope, rows, remembered = {}) {
  const rowIdCol = scope.columns.find((c) => c.key === 'rowId');
  const idNames = new Set([normHeader(rowIdCol?.header), normHeader(remembered.rowId)].filter(Boolean));
  const names = new Set(scope.columns.flatMap((c) => [normHeader(c.header), normHeader(remembered[c.key])]).filter(Boolean));
  for (let r = 0; r < Math.min(rows.length, HEADER_SEARCH_ROWS); r += 1) {
    const cells = (rows[r] || []).map(normHeader);
    if (cells.some((c) => idNames.has(c)) && cells.filter((c) => names.has(c)).length >= 2) return r;
  }
  return 0;
}

// A sort with the heading row in it ("My data has headers" off in Excel or
// Sheets) moves the heading row into the list: whole rows (Row ID column
// sorted too) or only the columns sorted (Row ID column left out, its
// heading still on top). Found when the top row holds at most one heading,
// a lower row holds two or more, and the rows between carry this tab's own
// Row IDs, so a title row the PM put above the headings is never taken for
// it. Gives the heading row and the columns it moved in (c1..c2), or null.
export function findSortedHeader(scope, rows, remembered = {}, ownToken = () => false) {
  const rowIdCol = scope.columns.find((c) => c.key === 'rowId');
  const idNames = new Set([normHeader(rowIdCol?.header), normHeader(remembered.rowId)].filter(Boolean));
  const names = new Set(scope.columns.filter((c) => c.key !== 'rowId').flatMap((c) => [normHeader(c.header), normHeader(remembered[c.key])]).filter(Boolean));
  const named = (row) => (row || []).flatMap((v, c) => (names.has(normHeader(v)) ? [c] : []));
  const idAt = (row) => (row || []).findIndex((v) => idNames.has(normHeader(v)));
  if (named(rows[0]).length >= 2) return null;
  let k = -1;
  for (let r = 1; r < rows.length; r += 1) if (named(rows[r]).length >= 2) { k = r; break; }
  if (k < 0) return null;
  const cols = named(rows[k]);
  const idInRow = idAt(rows[k]);
  // Whole rows: the Row ID heading went with the rest; else it stayed on top.
  const idCol = idInRow >= 0 ? idInRow : idAt(rows[0]);
  if (idCol < 0) return null;
  if (idInRow >= 0) cols.push(idInRow);
  const [from, to] = idInRow >= 0 ? [0, k - 1] : [1, k];
  let own = 0;
  for (let r = from; r <= to; r += 1) if (ownToken(cellText(rows[r]?.[idCol]).trim())) own += 1;
  if (!own) return null;
  const c1 = Math.min(...cols);
  const c2 = Math.max(...cols);
  // A column the sort left out (a heading still on top) between them: unsure.
  for (let c = c1; c <= c2; c += 1) if (!cols.includes(c) && (names.has(normHeader(rows[0]?.[c])) || idNames.has(normHeader(rows[0]?.[c])))) return null;
  if (idInRow < 0 && idCol >= c1 && idCol <= c2) return null;
  return { row: k, c1, c2 };
}

const isChoiceColumn = (column) => Boolean(column?.key?.startsWith('answer:')) && checklistItemKind(column.item) === 'choice';
const TICKED = ['y', 'yes', 'pass', 'ok', 'done', 'true', 'complete', 'completed', 'checked'];
const CLEARED = ['n', 'no', 'fail', 'false'];

/**
 * The pick-one answer a checkbox means (Excel's Insert > Checkbox, or a
 * TRUE/FALSE a PM typed): ticked is the set's yes-like answer (Y, Yes, Pass,
 * OK, Done...), cleared its no-like one. A one-answer set ("Done") clears to
 * blank. null when the set has no such answer.
 */
export function checkboxAnswerOf(answerValues, on) {
  const values = (answerValues || []).map(String);
  for (const word of on ? TICKED : CLEARED) {
    const hit = values.find((v) => v.trim().toLowerCase() === word);
    if (hit) return hit;
  }
  if (values.length === 1) return on ? values[0] : '';
  return null;
}

// A checkbox cell's answer text, or null when the cell is not a checkbox.
function checkboxCellAnswer(layout, column, raw) {
  if (!isChoiceColumn(column)) return null;
  const on = raw === true || (typeof raw === 'string' && raw.trim().toLowerCase() === 'true') ? true
    : raw === false || (typeof raw === 'string' && raw.trim().toLowerCase() === 'false') ? false : null;
  if (on === null) return null;
  // A set that really holds "TRUE" / "FALSE" answers takes them as typed.
  if (typeof raw === 'string' && layout.answerValues.some((v) => v.trim().toLowerCase() === raw.trim().toLowerCase())) return null;
  return checkboxAnswerOf(layout.answerValues, on);
}

// Turn one sheet cell into the app value for a field, or { error }.
function sheetValueToApp(layout, column, raw) {
  const text = cellText(raw).replace(/\r\n?/g, '\n');
  if (column.key === 'item' || column.key === 'notes') return { value: fitCell(text) };
  if (column.key === 'status') {
    const t = text.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
    if (!t) return { value: 'Open', status: 'open' };
    const hit = TRACKING_STATUSES.find((s) => s.label.toLowerCase() === t || s.value.replace(/-/g, ' ') === t);
    return hit ? { value: hit.label, status: hit.value } : { error: `"${text.trim()}" is not a status (use ${TRACKING_STATUSES.map((s) => s.label).join(', ')})` };
  }
  if (column.key === 'assignee') {
    const t = text.trim().toLowerCase();
    if (!t) return { value: '', assigneeId: null };
    const people = layout.people || [];
    const hit = people.find((p) => personCellName(p).toLowerCase() === t)
      || people.find((p) => p.email && p.email.toLowerCase() === t);
    if (hit) return { value: personCellName(hit), assigneeId: hit.id };
    return { error: `"${text.trim()}" is not someone on this document, so "${column.header}" was not changed` };
  }
  if (column.key === 'due') {
    if (!text.trim()) return { value: '', due: null };
    const day = dateAnswerOf(text.trim());
    return day ? { value: day, due: day } : { error: `"${text.trim()}" is not a date for "${column.header}"` };
  }
  if (column.key === 'entity') {
    const name = text.trim();
    if (!name) return { value: '', entity: null };
    const hit = layout.entities.find((e) => e.name.trim().toLowerCase() === name.toLowerCase());
    return hit ? { value: hit.name, entity: hit } : { error: `"${name}" is not one of this survey's entities` };
  }
  if (column.key.startsWith('answer:')) {
    const kind = checklistItemKind(column.item);
    if (kind === 'choice') {
      const box = checkboxCellAnswer(layout, column, raw);
      if (box != null) return { value: box };
      const t = text.trim();
      if (!t) return { value: '' };
      const hit = layout.answerValues.find((v) => v.toLowerCase() === t.toLowerCase());
      return hit ? { value: hit } : { error: `"${t}" is not an answer for "${column.header}" (use ${layout.answerValues.join(', ')})` };
    }
    const value = itemAnswerFor(column.item, text);
    return value === null ? { error: `"${text.trim()}" does not fit "${column.header}"` } : { value };
  }
  return { error: 'read-only column' };
}

// A cell as the value it would give the app, or { error } (used for new rows).
function sheetCellToApp(layout, column, raw) {
  if (isCellError(raw)) return { error: `"${column.header}" shows ${raw.error}, so it was skipped` };
  return sheetValueToApp(layout, column, raw);
}

// Write one app-side field value onto a marker (a copy).
function applyFieldToMarker(marker, key, conv, nowIso) {
  if (key === 'status' || key === 'assignee' || key === 'due') {
    const t = trackingOf(marker);
    if (key === 'status') t.status = conv.status;
    else if (key === 'assignee') t.assigneeId = conv.assigneeId;
    else t.due = conv.due;
    // Back to nothing set: no tracking at all, as the app keeps it.
    if (t.status === 'open' && !t.assigneeId && !t.due) delete marker.tracking;
    else marker.tracking = { ...t, updatedAt: nowIso, updatedBy: null };
    return;
  }
  if (key === 'item') marker.name = conv.value;
  else if (key === 'notes') marker.note = { ...noteObjectOf(marker.note ?? marker.notes), text: conv.value };
  else if (key === 'entity') {
    if (conv.entity) {
      marker.entityId = conv.entity.id;
      marker.entityName = conv.entity.name;
      marker.entityColor = conv.entity.color;
    } else {
      delete marker.entityId;
      delete marker.entityName;
      delete marker.entityColor;
    }
  } else if (key.startsWith('answer:')) {
    const id = key.slice(7);
    const responses = { ...(marker.checklistResponses || {}) };
    const prior = { ...(responses[id] || {}) };
    if (conv.value === '') {
      delete prior.selection;
      if (Object.keys(prior).length) responses[id] = prior; else delete responses[id];
    } else {
      responses[id] = { ...prior, selection: conv.value };
    }
    marker.checklistResponses = responses;
  }
}

const displayOf = (value) => {
  const t = isCellError(value) ? value.error : cellText(value);
  return t.length > 200 ? `${t.slice(0, 200)}…` : t;
};
// A short fingerprint of a cell's whole text. A card shows only the first
// 200 characters, so a change past them must still read as a new value
// (Codex, PR 2018: a long note's changed tail passed as the reviewed one).
export const textSig = (value) => {
  const t = isCellError(value) ? value.error : cellText(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i += 1) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${t.length.toString(36)}.${h.toString(36)}`;
};

/**
 * Plan one sync round.
 *
 * @param {object} args
 * @param {object} args.layout   buildSyncLayout output
 * @param {{sheets: Array<{sheetId:string, title:string, rows:any[][]}>}} args.grid
 *        the spreadsheet as read; rows[0] is the header row
 * @param {Object<string, object>} args.markers   live markers by id
 * @param {Object<string, {scopeId:string, fields:object}>} [args.baseline]
 *        per-marker field fingerprints both sides last agreed on
 * @param {object} [args.state]  link state: sheetIds, conflicts, choices,
 *        removedInSheet, tombstones, columnsSeen, problems
 * @param {{keyId:string, secret:string, signingDocId:string}} args.signing
 * @param {() => string} [args.newMarkerId]
 * @param {string} [args.sheetEditor]  Changed By for items changed or added in
 *        the sheet this round (round.js sheetEditorLabel)
 * @param {Date} [args.now]
 * @returns {Promise<object>} the plan (see bottom of the function)
 */
export async function planSheetRound({
  layout,
  grid,
  markers,
  baseline = {},
  state = {},
  signing,
  newMarkerId = () => `surveyMarker-${crypto.randomUUID()}`,
  sheetEditor = SHEET_EDITOR_UNKNOWN,
  now = new Date(),
  holdErase = false,
  lateSaves = false,
  lockedTabs = [],
  waitCells = null,
}) {
  const nextBaseline = { ...baseline };
  // Changed By labels the app's items carry, and the initials of whoever
  // edited the sheet: a row gone back to an older copy holds the first, a PM
  // stamping their own edit types the second.
  let knownBy = null;
  const knownChangedBy = () => knownBy || (knownBy = new Set(Object.values(markers || {}).map((m) => normLabel(m?.changedBy)).filter(Boolean)));
  const editorLabels = new Set(sheetEditor && sheetEditor !== SHEET_EDITOR_UNKNOWN ? [normLabel(String(sheetEditor).replace(/\s*\(sheet\)$/i, ''))] : []);
  // Tabs that already had items before this round: the first fill of a new
  // tab is all appends, and a PM renaming one of those is a rename.
  const scopesWithItems = new Set(Object.values(baseline || {}).map((b) => b?.scopeId).filter(Boolean));
  const rowWindowMs = lateSaves ? NEW_ROW_TAKEOVER_MS : NEW_ROW_TAKEOVER_LIVE_MS;
  // Many filled answers blanked in the sheet at once (an older copy restored
  // from version history, a column cleared by mistake): held until an editor
  // says which side is right, so field work is never wiped in one round.
  // 'allow' = clear them in the app too; 'restore' = write the app's back.
  // An editor's choice answers the held erase on the tabs it was counted on
  // (all of them, for a hold saved before holds named their tabs); blanks on
  // any other tab are held as usual, never answered by it.
  const choiceMode = state.eraseChoice === 'sheet' ? 'allow' : state.eraseChoice === 'app' ? 'restore' : null;
  const heldOn = Array.isArray(state.heldErase?.scopes) ? state.heldErase.scopes : null;
  const otherMode = (holdErase || state.heldErase) ? 'hold' : 'count';
  const eraseModeOf = (scopeId) => (choiceMode && (heldOn === null || heldOn.includes(scopeId)) ? choiceMode : otherMode);
  let erasing = 0;
  const erased = []; // { sheetId, row, col } of each blank counted in `erasing`
  let held = 0;
  const heldItems = new Set();
  const heldScopes = new Set();
  const next = {
    sheetIds: { ...(state.sheetIds || {}) },
    conflicts: { ...(state.conflicts || {}) },
    choices: { ...(state.choices || {}) },
    removedInSheet: { ...(state.removedInSheet || {}) },
    tombstones: { ...(state.tombstones || {}) },
    gone: { ...(state.gone || {}) },
    columnsSeen: { ...(state.columnsSeen || {}) },
    headers: { ...(state.headers || {}) },
    // "markerId|key" of cells that would not keep what Survey wrote (the
    // hidden part of merged cells): left alone until they hold a value.
    stuck: { ...(state.stuck || {}) },
    // "markerId|key" -> { t, was, wrote }: cells Survey wrote lately (see
    // RECENT_WRITE_MS), as fingerprints.
    recentWrites: Object.fromEntries(Object.entries(recentWritesOf(state.recentWrites, now.getTime()))
      .filter(([k]) => lateSaves || isRowWatch(k))),
    // "markerId|key" -> { t, before, pulled }: cells taken from the sheet
    // lately, with the agreed value from before (see UNDO_WATCH_MS).
    undoWatch: undoWatchOf(state.undoWatch, now.getTime()),
    problems: [],
    // Things that happened once, shown for NOTICE_MS: { t, message, markerId?, scopeId? }.
    notices: noticesOf(state.notices, now.getTime()),
    missingTabs: [],
    // Tabs still there that lost their Row ID column or heading row (deleted,
    // cleared, typed over): not synced until undone or rebuilt (putBackTab).
    brokenTabs: [],
    // Synced tabs the PM protected (Review > Protect Sheet): left alone, so
    // one locked tab doesn't stop every other tab (real Excel 11-10).
    lockedTabs: [],
    heldErase: null,
    // Excel only: the blocks of rows Survey added lately, { scopeId, t, n,
    // last } (last = the id of the block's last row). See shiftedRows below.
    recentAppends: lateSaves ? (Array.isArray(state.recentAppends) ? state.recentAppends : [])
      .filter((b) => b && now.getTime() - Number(b.t) <= NEW_ROW_TAKEOVER_MS).slice(-RECENT_APPENDS_MAX) : [],
  };
  const notice = (p) => {
    next.notices = [{ ...p, t: now.getTime() }, ...next.notices.filter((n) => n.message !== p.message)].slice(0, NOTICE_MAX);
  };
  const plan = {
    cellWrites: [], // { sheetId, title, row, col, value, markerId?, key? }   row/col are 0-based grid indexes
    // What must still be in the sheet when the writes go out: the Row ID next
    // to each write ({ token }) and the cell each write replaces ({ expect }).
    verify: [],     // { sheetId, title, row, col, token } | { sheetId, title, row, col, expect }
    appends: [],    // { sheetId, title, rows: any[][] }
    deletes: [],    // { sheetId, title, row, token }
    headerAdds: [], // { sheetId, title, row, col, header }
    // A heading row sorted into the list, moved back on top before anything
    // else: { sheetId, title, row, c1, c2, header, top } (see findSortedHeader).
    headerMoves: [],
    markerWrites: {},
    // Per item updated from the sheet: its baseline with only the pulled
    // fields moved on, for a round that saves the sheet's edits but holds
    // its own writes (round.js SHEET_BUSY_QUIET_MS).
    pullBaseline: {},
    summary: { toSheet: 0, toApp: 0, created: 0, appended: 0, deleted: 0, conflicts: 0 },
  };
  const nowIso = now.toISOString();
  const tokenFor = (markerId, scopeId) => generateRowIdToken({
    keyId: signing.keyId, secret: signing.secret, documentId: signing.signingDocId, scopeId, markerId,
  });
  const identify = async (token) => {
    const parsed = parseRowIdToken(token);
    if (!parsed.ok || parsed.documentId !== signing.signingDocId || parsed.keyId !== signing.keyId) return null;
    const known = `${signing.secret}\u0000${token}`;
    if (VERIFIED.has(known)) return parsed;
    if (!(await verifyRowIdSignature(parsed, signing.secret))) return null;
    if (VERIFIED.size >= 50000) VERIFIED.clear();
    VERIFIED.add(known);
    return parsed;
  };
  let newRowsLeft = MAX_NEW_ROWS_PER_ROUND;
  let newRowsWaiting = 0;

  const sheetsById = new Map((grid?.sheets || []).map((s) => [String(s.sheetId), s]));
  const locked = new Set((lockedTabs || []).map(String));
  const seenMarkers = new Set();
  const markersByScope = new Map();
  for (const [id, m] of Object.entries(markers || {})) {
    if (!m || typeof m !== 'object') continue;
    const scope = layout.scopes.find((s) => sameId(s.moduleId, m.moduleId) && sameId(s.categoryId, m.categoryId));
    if (!scope) continue;
    if (!markersByScope.has(scope.scopeId)) markersByScope.set(scope.scopeId, []);
    markersByScope.get(scope.scopeId).push(id);
  }

  for (const scope of layout.scopes) {
    const sheetId = next.sheetIds[scope.scopeId];
    const sheet = sheetId != null ? sheetsById.get(String(sheetId)) : null;
    if (!sheet) {
      next.missingTabs.push(scope.scopeId);
      continue;
    }
    // Nothing read or written: its items, baseline and remembered headers
    // stay as they were, and every change waits until it's unprotected.
    if (locked.has(String(sheet.sheetId))) {
      next.lockedTabs.push(scope.scopeId);
      next.problems.push({ scopeId: scope.scopeId, message: `"${sheet.title}" is protected in the sheet, so Survey can't write to it and isn't syncing it. Nothing is lost: its changes go in once it's unprotected.` });
      continue;
    }
    const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
    // A text column's cell as the sheet shows it, when Excel formatted a
    // number there (a PM typed 50%, $1,200 or 1/2 in a note: the tech sees
    // that, not 0.5, 1200 or a date). Every other cell as read.
    const shownOf = new Map();
    if (Array.isArray(sheet.shown)) rows.forEach((row, r) => { if (row && sheet.shown[r]) shownOf.set(row, sheet.shown[r]); });
    const cellOf = (row, column, col) => {
      const raw = row[col];
      const shown = isTextColumn(column) ? shownOf.get(row)?.[col] : null;
      return shown != null && !isCellError(raw) ? shown : raw;
    };
    // Cells hidden under a merged area (all but its top-left), when the host says.
    const hasMerges = Array.isArray(sheet.merges);
    const merges = hasMerges ? sheet.merges : [];
    const coveredByMerge = (r, c) => merges.some((m) => r >= m.r0 && r < m.r1 && c >= m.c0 && c < m.c1 && (r !== m.r0 || c !== m.c0));
    const remembered = next.headers[scope.scopeId] || {};
    // The heading row sorted into the list: nothing else is read or written
    // on this tab until it is back on top (the rows above it would read as
    // no list at all, the columns under it as renamed).
    const sortedHead = findSortedHeader(scope, rows, remembered, (t) => {
      const p = parseRowIdToken(t);
      return p.ok && p.documentId === signing.signingDocId && p.scopeId === scope.scopeId;
    });
    if (sortedHead) {
      const { row: k, c1, c2 } = sortedHead;
      const span = (row) => Array.from({ length: c2 - c1 + 1 }, (_, i) => row?.[c1 + i] ?? '');
      plan.headerMoves.push({ sheetId: sheet.sheetId, title: sheet.title, row: k, c1, c2, header: span(rows[k]), top: span(rows[0]) });
      notice({ scopeId: scope.scopeId, message: `The heading row of "${sheet.title}" was sorted into the list (row ${k + 1}), so Survey moved it back to the top. The rows keep your sort. To sort without the headings, tick "My data has headers".` });
      continue;
    }
    const headerAt = findHeaderRow(scope, rows, remembered);
    const header = rows[headerAt] || [];
    const { colOfKey, renamed } = mapHeader(scope, header, remembered);
    const repeatsHeader = (row) => [...colOfKey].filter(([key, c]) => key !== 'rowId' && normHeader(header[c]) && normHeader(row?.[c]) === normHeader(header[c])).length >= 2;
    const where = (r) => `Row ${r + 1} in "${sheet.title}"`;
    // A column the template renamed keeps its place; its header follows the template.
    for (const column of renamed) {
      plan.headerAdds.push({ sheetId: sheet.sheetId, title: sheet.title, row: headerAt, col: colOfKey.get(column.key), header: column.header });
    }
    // New template columns (a checklist line added since the link) go on the
    // end of the header; a column someone deleted in the sheet stays deleted.
    const seen = new Set(next.columnsSeen[scope.scopeId] || []);
    // New headers go right of every used column, headed or not, so a column
    // of the PM's own with no header is never written over.
    let width = rows.reduce((w, row) => {
      let n = (row || []).length;
      while (n > 0 && isBlankCell(row[n - 1])) n -= 1;
      return Math.max(w, n);
    }, header.length);
    const addedKeys = new Set();
    for (const column of scope.columns) {
      if (!colOfKey.has(column.key) && !seen.has(column.key)) {
        addedKeys.add(column.key);
        plan.headerAdds.push({ sheetId: sheet.sheetId, title: sheet.title, row: headerAt, col: width, header: column.header });
        colOfKey.set(column.key, width);
        width += 1;
      }
      seen.add(column.key);
    }
    next.columnsSeen[scope.scopeId] = [...seen];
    // A column that had gone (deleted, or its header renamed) and is back
    // this round. When a PM puts a deleted column back blank, its blank cells
    // are not the PM clearing every value (real Excel, 11-10: all 8 notes of
    // a sheet were wiped): they count as unchanged, so the app fills them.
    const lastHeaders = state.headers?.[scope.scopeId];
    const backKeys = new Set(lastHeaders && Object.keys(lastHeaders).length
      ? scope.columns.filter((c) => colOfKey.has(c.key) && !addedKeys.has(c.key) && !(c.key in lastHeaders)
        && (state.columnsSeen?.[scope.scopeId] || []).includes(c.key)).map((c) => c.key)
      : []);
    next.headers[scope.scopeId] = Object.fromEntries(scope.columns.filter((c) => colOfKey.has(c.key)).map((c) => [c.key, c.header]));
    const rowIdCol = colOfKey.get('rowId');
    if (rowIdCol == null) {
      // Nothing is written to it, and what it last looked like is kept, so
      // an Undo in the sheet is picked up again as it was.
      next.brokenTabs.push(scope.scopeId);
      next.headers[scope.scopeId] = remembered;
      if (state.columnsSeen?.[scope.scopeId]) next.columnsSeen[scope.scopeId] = state.columnsSeen[scope.scopeId];
      plan.headerAdds = plan.headerAdds.filter((h) => !sameId(h.sheetId, sheet.sheetId));
      continue;
    }
    // Say so when a column stopped syncing because its header was renamed or
    // the column deleted in the sheet; silently dropping it hid lost edits.
    for (const column of scope.columns) {
      if (column.key !== 'rowId' && !colOfKey.has(column.key) && columnIsEditable(column)) {
        next.problems.push({ scopeId: scope.scopeId, message: `"${sheet.title}" has no "${column.header}" column (renamed or deleted in the sheet), so that column is not synced. Name a column "${column.header}" to sync it again.` });
      }
    }
    const mappedCols = new Set(colOfKey.values());
    // The list's own columns: Survey's, plus any headed column of the PM's
    // right next to them. When a PivotTable beside the list stops a
    // whole-row delete or insert (real Excel 11-10: every round failed),
    // rows are cut or opened across just these.
    let listCols = Math.max(...mappedCols) + 1;
    while (listCols < header.length && !isBlankCell(header[listCols])) listCols += 1;
    // Survey's own columns alone: the last resort when even those rows won't
    // move (a column added past the PivotTable).
    const ownCols = [...mappedCols].sort((a, b) => a - b);

    const sheetRecordOf = (row, base) => {
      const rec = { ...base, answers: { ...(base.answers || {}) } };
      for (const column of scope.columns) {
        if (!columnIsEditable(column) || !colOfKey.has(column.key)) continue;
        const raw = cellOf(row, column, colOfKey.get(column.key));
        if (isCellError(raw)) continue; // a failed formula tells us nothing about the value
        // A checkbox reads as the answer it means, so it never looks changed.
        setField(rec, column.key, checkboxCellAnswer(layout, column, raw) ?? cellText(raw));
      }
      return rec;
    };
    // What to put in a cell for `want`: a checkbox stays a checkbox (TRUE or
    // FALSE) when the answer is one it can show, instead of turning into "Y".
    const sheetWant = (key, want, was) => {
      if (typeof was !== 'boolean') return want;
      const column = scope.columns.find((c) => c.key === key);
      if (!isChoiceColumn(column)) return want;
      if (want === checkboxAnswerOf(layout.answerValues, true)) return true;
      if (want === (checkboxAnswerOf(layout.answerValues, false) ?? '')) return false;
      return want;
    };
    // True when the cell already says `want`: as stored, or (a text column)
    // as the sheet shows it. A PM's 50% stays the number 0.5 formatted as a
    // percent, and a formula stays a formula, instead of Survey writing its
    // own copy of the shown text over it.
    const cellSays = (row, key, want) => {
      const col = colOfKey.get(key);
      if (sameCell(row[col], want)) return true;
      const column = scope.columns.find((c) => c.key === key);
      return isTextColumn(column) && sameCell(cellOf(row, column, col), want);
    };
    const writeCell = (rowIndex, key, value, was, markerId = null) => {
      const col = colOfKey.get(key);
      if (col == null) return;
      // Row ID writes carry the item's name, so a round whose rows moved
      // under it can find which row the Row ID belongs on.
      plan.cellWrites.push({ sheetId: sheet.sheetId, title: sheet.title, row: rowIndex, col, value, headerRow: headerAt, ...(markerId ? { markerId, key } : {}),
        ...(key === 'rowId' ? { rowIdFor: String(sheet.rows?.[rowIndex]?.[colOfKey.get('item')] ?? '').trim(), itemCol: colOfKey.get('item') ?? -1 } : {}) });
      plan.verify.push({ sheetId: sheet.sheetId, title: sheet.title, row: rowIndex, col, expect: was ?? null });
    };
    const rowFor = async (markerId, marker) => {
      const rec = appRecordOf(marker, scope, layout);
      const out = new Array(width).fill('');
      for (const column of scope.columns) {
        const col = colOfKey.get(column.key);
        if (col == null) continue;
        out[col] = column.key === 'rowId' ? await tokenFor(markerId, scope.scopeId) : cellValueFor(scope, column.key, rec);
      }
      return { out, rec };
    };

    const inThisScope = (m) => sameId(m?.moduleId, scope.moduleId) && sameId(m?.categoryId, scope.categoryId);
    // How many of the sheet's editable cells differ from what both sides last
    // agreed on (fields in the old fingerprint format compared in that format).
    const sheetChanges = async (row, fields) => {
      const sheetRec = sheetRecordOf(row, {});
      const fps = fieldPrintsOf(sheetRec);
      const legacy = fieldsOf(fields).some((k) => isLegacyPrint(getFp(fields, k)));
      const oldFps = legacy ? (await computeRowFingerprints(sheetRec)).fieldFingerprints : null;
      let n = 0;
      for (const c of scope.columns) {
        if (!columnIsEditable(c) || !colOfKey.has(c.key)) continue;
        if (isCellError(row[colOfKey.get(c.key)])) { n += 1; continue; }
        const was = getFp(fields, c.key);
        if (was != null && getFp(isLegacyPrint(was) ? oldFps : fps, c.key) !== was) n += 1;
      }
      return n;
    };
    const hasOwnData = (row) => row.some((c, i) => !mappedCols.has(i) && !isBlankCell(c));
    // A deleted item's kept row: what it holds (Row ID aside), to notice the
    // PM still changing it, and the panel's note saying why it stays.
    const keptRowPrint = (row) => cyrb53(row.map((c, i) => (i === rowIdCol ? '' : cellText(c))).join('\u0001').replace(/\u0001+$/, ''));
    const keptRowNotice = (markerId, row, r) => {
      const name = colOfKey.has('item') ? cellText(row[colOfKey.get('item')]).trim() : '';
      // One note a row, however its number or name has changed since. The
      // round's own note for a delete that clashed with a sheet edit ("just
      // after its row was changed") keeps its wording and starts again.
      const mine = (n) => n.markerId === markerId && /row was kept/.test(n.message);
      const clash = next.notices.find((n) => mine(n) && /just after its row was changed/.test(n.message));
      next.notices = next.notices.filter((n) => !mine(n));
      notice({ markerId, scopeId: scope.scopeId, message: clash ? clash.message : `${where(r)}: "${name || 'An item'}" was deleted in Survey, but its row was kept because it has changes made in the sheet. Delete the row if it should go.` });
    };
    // A new name in the Item cell of the row Survey appended for markerId,
    // within the new-row window (NEW_ROW_TAKEOVER_MS) and not split yet: the
    // keys the PM typed there (cells unlike what Survey wrote), else null.
    // Against the round's starting baseline, as a tab done earlier this round
    // may already have moved the item's baseline to its new category.
    const typedOverNewRow = (markerId, row) => {
      const watch = next.recentWrites[`${markerId}|+row`];
      const base = baseline[markerId];
      if (!watch || watch.took || !base || !nextBaseline[markerId] || base.scopeId !== scope.scopeId || !colOfKey.has('item')) return null;
      if (now.getTime() - Number(watch.t) > rowWindowMs || !cellText(row[colOfKey.get('item')]).trim()) return null;
      const fps = fieldPrintsOf(sheetRecordOf(row, {}));
      if (getFp(fps, 'item') === getFp(base.fields, 'item')) return null;
      return new Set(scope.columns.filter((c) => columnIsEditable(c) && colOfKey.has(c.key) && getFp(fps, c.key) !== getFp(base.fields, c.key)).map((c) => c.key));
    };

    // Read every Row ID once. When a row was copied (Row ID and all), the copy
    // closest to what both sides last agreed on is the item's own row and the
    // others are new items, wherever the copy was pasted.
    const ids = new Map(); // r -> parsed Row ID or null
    const copies = new Map(); // markerId -> [r]
    for (let r = headerAt + 1; r < rows.length; r += 1) {
      const row = rows[r] || [];
      if (isBlankRow(row)) continue;
      const token = cellText(row[rowIdCol]).trim();
      const parsed = token ? await identify(token) : null;
      ids.set(r, parsed);
      if (parsed && parsed.scopeId === scope.scopeId) copies.set(parsed.markerId, [...(copies.get(parsed.markerId) || []), r]);
    }
    const ownRow = new Map(); // markerId -> r
    for (const [markerId, list] of copies) {
      if (list.length < 2) { ownRow.set(markerId, list[0]); continue; }
      const fields = nextBaseline[markerId]?.fields;
      let best = list[0];
      if (fields) {
        let bestN = Infinity;
        for (const r of list) {
          const n = await sheetChanges(rows[r], fields);
          if (n < bestN) { bestN = n; best = r; }
        }
      }
      ownRow.set(markerId, best);
    }

    // Items of this tab that were in the sheet and have no row now, by name.
    // A row with a broken Row ID (typed over, cleared, pasted over) and one of
    // these names is that item's row, not a second item (real Excel 11-10:
    // a typo in the hidden Row ID made a duplicate of the item in Survey).
    const lostByName = new Map();
    const lostIds = []; // the same items, named or not, for tokenMatch
    for (const markerId of markersByScope.get(scope.scopeId) || []) {
      // An item already gone from the sheet in an earlier round is not
      // matched: a new row typed later with its name is a new item, not the
      // old one with its old answers.
      if (copies.has(markerId) || nextBaseline[markerId]?.scopeId !== scope.scopeId || next.tombstones[markerId] || state.removedInSheet?.[markerId]) continue;
      if (markers[markerId]) lostIds.push(markerId);
      const name = String(markers[markerId]?.name ?? '').trim().toLowerCase();
      if (!name) continue;
      lostByName.set(name, [...(lostByName.get(name) || []), markerId]);
    }

    // A Row ID changed in place: Find and Replace in Excel and Google Sheets
    // also changes the hidden Row ID column (real Excel 11-14: Replace All on
    // a two-letter tag changed all 150 Row IDs along with the names, and every
    // row became a twin item). Row IDs use only A-Z, 2-7 and dots, so a tag of
    // capitals can match every one: the survey's own part is the same in all.
    // A changed Row ID still shares most of its own text (the item's part and
    // its signature) with the one it was, and none with any other item's, so
    // it is matched to the item it is clearly closest to, among this tab's
    // items that have no row now.
    const gramsOf = (t) => { const out = new Set(); const u = String(t).toUpperCase(); for (let i = 0; i + 4 <= u.length; i += 1) out.add(u.slice(i, i + 4)); return out; };
    let lostGrams = null;
    let rowIdsMatched = 0;
    const tokenMatch = async (token) => {
      if (token.length < 24 || !lostIds.length) return null;
      if (!lostGrams) {
        lostGrams = await Promise.all(lostIds.map(async (id) => ({ id, grams: gramsOf(await tokenFor(id, scope.scopeId)) })));
        // Runs every candidate holds (the survey's and the tab's own parts)
        // tell them apart from nothing, so only the rest is compared.
        if (lostGrams.length > 1) {
          const common = [...lostGrams[0].grams].filter((g) => lostGrams.every((c) => c.grams.has(g)));
          for (const c of lostGrams) for (const g of common) c.grams.delete(g);
          lostGrams.common = new Set(common);
        }
      }
      const grams = gramsOf(token);
      if (lostGrams.common) for (const g of lostGrams.common) grams.delete(g);
      if (!grams.size) return null;
      let best = null; let bestScore = 0; let second = 0;
      for (const c of lostGrams) {
        if (seenMarkers.has(c.id)) continue;
        let n = 0;
        for (const g of grams) if (c.grams.has(g)) n += 1;
        const score = c.grams.size ? n / Math.max(grams.size, c.grams.size) : 0;
        if (score > bestScore) { second = bestScore; bestScore = score; best = c.id; } else if (score > second) second = score;
      }
      return best && bestScore >= ROW_ID_MATCH_MIN && bestScore - second >= ROW_ID_MATCH_MARGIN ? best : null;
    };

    // Excel on the web, real browser (11-12): a PM's new row typed 10 to 60 s
    // after Survey inserted N rows at the end of the list is saved N rows
    // lower than typed, and sometimes only its Item moves (the note stays on
    // the row typed). The offset is always the size of a recent insert, the
    // row typed sits right under Survey's new rows, and the rows between are
    // blank. Such a row's cells go back to the row typed, and both rows wait
    // for the next round, which reads them as one new row.
    const shiftedRows = new Set();
    const blocks = lateSaves ? next.recentAppends.filter((b) => b.scopeId === scope.scopeId && now.getTime() - Number(b.t) <= rowWindowMs) : [];
    if (blocks.length && colOfKey.has('item')) {
      const lastOf = new Map(blocks.filter((b) => !b.above).map((b) => [String(b.last), b]));
      // Each block's own size, and the sum of the latest blocks back from the
      // newest (real Excel 11-12: inserts of 2 then 1 saved the row 3 low,
      // while the first fill of 6, also in the window, was not counted).
      const sizes = blocks.map((b) => Number(b.n));
      const tails = sizes.map((_, i) => sizes.slice(i).reduce((a, b) => a + b, 0));
      const offsets = [...new Set([...sizes, ...tails])].filter((n) => n > 0);
      const itemCol = colOfKey.get('item');
      // A totals line: text in the Row ID column, or an Item that is only a
      // totals label. Never moved as a PM's new row.
      const notNewRow = (row) => !!cellText(row[rowIdCol]).trim() || TOTALS_ONLY.test(cellText(row[itemCol]).trim());
      const filledKeys = (row) => scope.columns.filter((c) => c.key !== 'rowId' && colOfKey.has(c.key) && !isBlankCell(row[colOfKey.get(c.key)])).map((c) => c.key);
      for (let o = headerAt + 2; o < rows.length; o += 1) {
        const above = ids.get(o - 1);
        if (!above || !lastOf.has(String(above.markerId)) || ownRow.get(above.markerId) !== o - 1) continue;
        const typed = rows[o] || [];
        if (ids.get(o) || !isBlankCell(typed[itemCol]) || hasOwnData(typed)) continue; // a Row ID, a name or the PM's own columns: not this
        // Anything in the Row ID column ("Total" on an Excel table's Total
        // Row) or a cell that is only a totals label: the PM's totals line,
        // not a typed row. A note that merely starts with "Total ..." is the
        // PM's typing and still joins.
        if (cellText(typed[rowIdCol]).trim() || TOTALS_ONLY.test(cellText(typed.find((c) => !isBlankCell(c))).trim())) continue;
        for (const n of offsets) {
          const x = o + n;
          const low = rows[x] || [];
          if (!ids.has(x) || ids.get(x) || isBlankCell(low[itemCol]) || hasOwnData(low) || notNewRow(low)) continue;
          let between = true;
          for (let k = o + 1; k < x; k += 1) if (ids.has(k)) { between = false; break; }
          if (!between) continue;
          const typedKeys = new Set(filledKeys(typed));
          const lowKeys = filledKeys(low);
          if (lowKeys.some((k) => typedKeys.has(k))) continue;
          if (typedKeys.size) {
            for (const k of lowKeys) {
              writeCell(o, k, low[colOfKey.get(k)], typed[colOfKey.get(k)] ?? null);
              writeCell(x, k, '', low[colOfKey.get(k)]);
            }
            shiftedRows.add(o); shiftedRows.add(x);
            break;
          }
          // A whole row, or a block of new rows right under it (a PM's paste:
          // real Excel 11-12, 3 rows pasted 10 s after Survey's 3-row insert
          // all saved 3 low), goes back up as one block, in order. Where the
          // block is longer than the gap, its lower rows land on rows the
          // block itself leaves.
          let len = 1;
          for (let s2 = x + 1; s2 < rows.length; s2 += 1) {
            const r2 = rows[s2] || [];
            if (!ids.has(s2) || ids.get(s2) || isBlankCell(r2[itemCol]) || hasOwnData(r2) || notNewRow(r2)) break;
            len += 1;
          }
          const finalAt = new Map();
          for (let k = 0; k < len; k += 1) finalAt.set(x + k, null);
          for (let k = 0; k < len; k += 1) finalAt.set(o + k, rows[x + k] || []);
          for (const [r2, src] of finalAt) {
            const cur = rows[r2] || [];
            for (const k of new Set([...filledKeys(cur), ...(src ? filledKeys(src) : [])])) {
              const want = src && !isBlankCell(src[colOfKey.get(k)]) ? src[colOfKey.get(k)] : '';
              const was = cur[colOfKey.get(k)] ?? null;
              if (cellText(want) === cellText(was ?? '')) continue;
              writeCell(r2, k, want, was);
            }
            shiftedRows.add(r2);
          }
          break;
        }
      }
    }

    // One column sorted by itself, apart from the rest of each row (Excel on
    // the web asks "Expand your selection?" and a PM picks "Just sort"; real
    // Excel 11-14): the values stay but land on other items' rows, so every
    // item would take another's value. Seen as a column whose changed cells
    // hold exactly the values they held before, reshuffled: each item keeps
    // its own value (or the one a tech just gave it) and it goes back in the
    // sheet. A whole-list sort moves Row IDs with their rows and never shows
    // up here; a swap of two or three cells is a person's edit, and so are
    // changed cells left out of order (a PM flipping two Y to N and two N to
    // Y in one save: same values, reshuffled, but no sort leaves Y N Y N).
    const shuffled = new Set(); // `${markerId}|${key}`
    // `${markerId}|${key}` -> what a PM typed into a moved row: written to
    // the marker's own row, read as an edit next round (see rowsMoved).
    const carriedEdits = new Map();
    const clearedRows = []; // rows with every cell cleared, put back (mergeRow)
    {
      const live = [];
      for (const [markerId, r] of ownRow) {
        const marker = markers[markerId];
        const fields = nextBaseline[markerId]?.fields;
        if (!marker || !inThisScope(marker) || !fields || shiftedRows.has(r)) continue;
        live.push({ markerId, r, row: rows[r] || [], fields, sheetFps: fieldPrintsOf(sheetRecordOf(rows[r] || [], {})) });
      }
      live.sort((x, y) => x.r - y.r);
      const editable = scope.columns.filter((c) => c.key !== 'rowId' && columnIsEditable(c) && colOfKey.has(c.key));
      const usable = (x, key) => {
        const was = getFp(x.fields, key);
        return was != null && !isLegacyPrint(was) && !isCellError(x.row[colOfKey.get(key)]);
      };

      // Whole rows sorted or moved without the hidden Row ID column (a PM
      // selects the visible columns, or Item to Notes, and sorts them; real
      // Excel 11-14): each changed row holds, in the columns that changed,
      // exactly what another changed item held. Every such row goes back to
      // its own item. Checked first, as one column alone is often not left
      // in order and would be missed below.
      let rowsMoved = (() => {
        const keys = editable.map((c) => c.key).filter((key) => live.some((x) => usable(x, key) && getFp(x.sheetFps, key) !== getFp(x.fields, key)));
        if (keys.length < 2) return null;
        const changed = live.filter((x) => keys.some((key) => getFp(x.sheetFps, key) !== getFp(x.fields, key)));
        // Two rows that swapped names as well (Item moved with them) are a
        // move too: no one renames two markers to each other's names.
        const named = keys.includes('item') && changed.every((x) => !isBlankCell(x.row[colOfKey.get('item')]) && getFp(x.sheetFps, 'item') !== getFp(x.fields, 'item'));
        if (changed.length < (named ? 2 : SHUFFLE_MIN) || !changed.every((x) => keys.every((key) => usable(x, key)))) return null;
        const tuple = (fps) => JSON.stringify(keys.map((key) => getFp(fps, key)));
        const pool = new Map();
        for (const x of changed) pool.set(tuple(x.fields), [...(pool.get(tuple(x.fields)) || []), x]);
        const left = [];
        for (const x of changed) {
          const t = tuple(x.sheetFps);
          if (pool.get(t)?.length) pool.get(t).shift(); else left.push(x);
        }
        // A row the PM also typed into after the sort (a person editing the
        // sheet at the same time, real Excel 11-15): still its marker's row
        // when its name is that of exactly one marker left over. Its typing
        // goes with it to that marker's own row (`carried`), to come in next
        // round as a plain edit. Only a few such rows, among clear moves.
        const carried = new Map();
        if (left.length) {
          if (!keys.includes('item') || left.length > Math.max(1, Math.floor(changed.length / 4)) || changed.length - left.length < 2) return null;
          const unclaimed = [...pool.values()].flat();
          for (const x of left) {
            const name = getFp(x.sheetFps, 'item');
            const owners = unclaimed.filter((y) => getFp(y.fields, 'item') === name);
            if (owners.length !== 1 || isBlankCell(x.row[colOfKey.get('item')])) return null;
            const y = owners[0];
            unclaimed.splice(unclaimed.indexOf(y), 1);
            for (const key of keys) {
              if (getFp(x.sheetFps, key) !== getFp(y.fields, key)) carried.set(`${y.markerId}|${key}`, x.row[colOfKey.get(key)]);
            }
          }
        }
        return { keys, changed, carried };
      })();
      if (rowsMoved) {
        for (const [flag, value] of rowsMoved.carried) carriedEdits.set(flag, value);
        for (const x of rowsMoved.changed) for (const key of rowsMoved.keys) shuffled.add(`${x.markerId}|${key}`);
        notice({ scopeId: scope.scopeId, message: `Rows in "${sheet.title}" were sorted or moved without their hidden Row ID column, so values landed on other markers' rows. Survey put each row back on its own marker (${rowsMoved.changed.length} rows). To sort the list, select all of it first.` });
      }

      // Rows taken out of some columns only, at more than one place (Data >
      // Remove Duplicates on the visible columns, the hidden Row ID column
      // left out; real Excel 11-15): from the first changed row down, each
      // row holds what a marker further down held, in list order, with
      // markers skipped where rows went, and blanks at the bottom. Every
      // marker took a later one's name and values. Each row goes back to its
      // own marker, removed rows included. (One place is a plain "shift
      // cells up", found below.)
      if (!rowsMoved && live.length >= SHUFFLE_MIN) {
        rowsMoved = (() => {
          const keys = editable.map((c) => c.key).filter((key) => live.some((x) => getFp(x.sheetFps, key) !== getFp(x.fields, key)));
          if (!keys.length) return null;
          const tuple = (fps) => JSON.stringify(keys.map((key) => getFp(fps, key)));
          const blank = tuple(fieldPrintsOf(sheetRecordOf([], {})));
          const i0 = live.findIndex((x) => tuple(x.sheetFps) !== tuple(x.fields));
          if (i0 < 0 || !live.slice(i0).every((x) => keys.every((key) => usable(x, key)))) return null;
          let j = i0; let cuts = 0; let pulled = 0; let ended = false;
          const values = new Set();
          for (let i = i0; i < live.length; i += 1) {
            const t = tuple(live[i].sheetFps);
            if (ended || (t === blank && tuple(live[i].fields) !== blank)) {
              if (t !== blank) return null;
              ended = true;
              continue;
            }
            let k = j;
            while (k < live.length && tuple(live[k].fields) !== t) k += 1;
            if (k >= live.length) return null;
            if (k > j) cuts += 1;
            if (k > i) { pulled += 1; values.add(t); }
            j = k + 1;
          }
          if (cuts < 2 || pulled < 2 || values.size < 2) return null;
          return { keys, changed: live.slice(i0), carried: new Map(), cut: true };
        })();
        if (rowsMoved) {
          for (const x of rowsMoved.changed) for (const key of rowsMoved.keys) shuffled.add(`${x.markerId}|${key}`);
          notice({ scopeId: scope.scopeId, message: `Rows in "${sheet.title}" were taken out of only some columns (Remove Duplicates, or Delete with "Shift cells up", the hidden Row ID column left out), so values landed on other markers' rows. Survey put each row back on its own marker (${rowsMoved.changed.length} rows). To remove a marker's row, delete the whole row.` });
        }
      }

      // Cells inserted or deleted in a few columns only ("Shift cells down"
      // or "up", or Insert with only the visible cells of a row selected, the
      // hidden Row ID column left out; real Excel 11-14): every value below
      // moves onto the next or previous item's row while the Row IDs stay,
      // and the last ones drop off the end of the list or get pulled up from
      // under it. Seen as a column whose cells from some row down hold, each,
      // the value of the item `by` rows above (down) or below (up). A column
      // with three or more different values shows it; one with fewer (Y / N)
      // joins when it fits the same move. Each item keeps its own value, as
      // for a sort; values pushed off the end are cleared, and a new item a
      // PM typed in the gap goes there instead, to come in next round.
      const atRow = new Map(live.map((x) => [x.r, x]));
      const lastItem = live.length ? live[live.length - 1].r : -1;
      const rowFps = new Map();
      const fpsAt = (r) => {
        if (!rowFps.has(r)) rowFps.set(r, fieldPrintsOf(sheetRecordOf(rows[r] || [], {})));
        return rowFps.get(r);
      };
      // Rows past the list a move down pushed values onto: no Row ID.
      const tailRow = (r) => r < rows.length && !ids.get(r) && !cellText((rows[r] || [])[rowIdCol]).trim();
      // How well one column fits a move of `by` rows from list row `k` down:
      // null when a cell from k down breaks it, else the evidence: cells that
      // changed into the value of the item `by` rows away (fit), values
      // pushed off the end of the list (tail), and cells the move left empty
      // that held a value (gap).
      const fitOf = (key, { by, k }) => {
        const fit = []; const exposed = []; const gap = [];
        for (let r = k; r <= lastItem; r += 1) {
          const x = atRow.get(r);
          if (!x || !usable(x, key)) return null;
          const from = r - by >= k && r - by <= lastItem ? atRow.get(r - by) : null;
          if (!from) {
            // The inserted gap holds no value it held before.
            if (by > 0 && !isBlankCell(x.row[colOfKey.get(key)]) && getFp(x.sheetFps, key) === getFp(x.fields, key)) return null;
            exposed.push(x);
            if (isBlankCell(x.row[colOfKey.get(key)]) && getFp(x.sheetFps, key) !== getFp(x.fields, key)) gap.push(x);
            continue;
          }
          if (getFp(from.fields, key) !== getFp(x.sheetFps, key)) return null;
          if (getFp(x.sheetFps, key) !== getFp(x.fields, key)) fit.push(x);
        }
        const tail = [];
        for (let r = lastItem + 1; by > 0 && r <= lastItem + by; r += 1) {
          const from = atRow.get(r - by);
          if (from && r - by >= k && tailRow(r) && !isBlankCell((rows[r] || [])[colOfKey.get(key)]) && getFp(fpsAt(r), key) === getFp(from.fields, key)) tail.push(r);
        }
        const values = [...fit.map((x) => getFp(x.sheetFps, key)), ...tail.map((r) => getFp(fpsAt(r), key))];
        // Every value the move touched, before and after, empty aside: a
        // Y / N column never shows three.
        const blank = printOf('');
        const seen = new Set([...values, ...[...fit, ...gap].map((x) => getFp(x.fields, key))].filter((fp) => fp !== blank)).size;
        return { by, k, fit: fit.length, tail: tail.length, gap: gap.length, values, seen, cells: [...fit, ...exposed], changed: fit.length + gap.length > 0 };
      };
      // Moves worth trying: for each column, the one or two `by` most of its
      // changed cells agree on, from its first changed row.
      const candidates = new Map();
      for (const column of rowsMoved ? [] : editable) {
        const key = column.key;
        const changed = live.filter((x) => usable(x, key) && getFp(x.sheetFps, key) !== getFp(x.fields, key));
        if (!changed.length) continue;
        const votes = new Map();
        for (const x of changed) {
          for (let by = -SHIFT_MAX; by <= SHIFT_MAX; by += 1) {
            const from = by && atRow.get(x.r - by);
            if (from && getFp(from.fields, key) === getFp(x.sheetFps, key)) votes.set(by, (votes.get(by) || 0) + 1);
          }
        }
        // A value pushed off the end of the list votes too: on the last item
        // or two, a move down changes too few list cells to show otherwise.
        for (let r = lastItem + 1; r <= lastItem + SHIFT_MAX && tailRow(r); r += 1) {
          if (isBlankCell((rows[r] || [])[colOfKey.get(key)])) continue;
          for (let by = 1; by <= SHIFT_MAX; by += 1) {
            const from = atRow.get(r - by);
            if (from && usable(from, key) && getFp(from.fields, key) === getFp(fpsAt(r), key)
              && getFp(from.sheetFps, key) !== getFp(from.fields, key)) votes.set(by, (votes.get(by) || 0) + 1);
          }
        }
        // The move can start a few rows above the first changed cell, where
        // the cells it touched were empty before as well.
        for (const [by] of [...votes].sort((a, b) => b[1] - a[1]).slice(0, 2)) {
          for (let k = changed[0].r; k >= Math.max(live[0].r, changed[0].r - Math.abs(by)); k -= 1) {
            if (atRow.has(k)) candidates.set(`${by}|${k}`, { by, k });
          }
        }
      }
      // A move is taken when one column shows it on its own (two fits, and
      // four pieces of evidence with three different values, or three with
      // three different filled values before and after), or when two or more
      // columns that fit it show, together, as much. Columns that fit the
      // move and changed join it.
      const shifted = new Map(); // key -> { by, k, cells }
      const moves = [];
      const strength = (f) => f.fit + f.tail + f.gap;
      // Rows under the list holding nothing but the values a move down
      // pushed there: no Row ID, no PM column, and every filled synced cell
      // the value of the item `by` rows above.
      const cleanTail = (f) => {
        if (f.by <= 0 || !f.tail) return false;
        const synced = new Set(scope.columns.map((c) => colOfKey.get(c.key)).filter((c) => c != null));
        for (let r = lastItem + 1; r <= lastItem + f.by && r < rows.length; r += 1) {
          if (!tailRow(r)) return false;
          const row = rows[r] || [];
          const from = atRow.get(r - f.by);
          if (row.some((c, i) => !isBlankCell(c) && !synced.has(i))) return false;
          for (const c of editable) {
            if (isBlankCell(row[colOfKey.get(c.key)])) continue;
            if (!from || r - f.by < f.k || getFp(fpsAt(r), c.key) !== getFp(from.fields, c.key)) return false;
          }
        }
        return true;
      };
      const taken = (fits) => {
        const solo = fits.some((f) => f.fit >= 2 && ((strength(f) >= SHUFFLE_MIN && new Set(f.values).size >= 3) || (strength(f) >= 3 && f.seen >= 3)));
        // Cells inserted on the last item or two ("Shift cells down"): the
        // list shows only a gap and a fit or two, but the value pushed off the
        // end sits under the list on its own, which a person's edit does not
        // leave. A move up ("Shift cells up") pulls in only a blank, which
        // reads exactly like a person clearing a cell or moving a value, so
        // it still needs the evidence above.
        const pushedOff = fits.length && fits.every((f) => f.by > 0) && fits.some((f) => f.tail >= 1 && strength(f) >= 2 && cleanTail(f));
        if (pushedOff) return true;
        // A list this short shows a move only by what it pushed off the end.
        if (live.length < SHUFFLE_MIN) return false;
        const backing = fits.filter((f) => f.fit + f.tail >= 1 && strength(f) >= 2);
        const pooled = backing.length >= 2 && backing.reduce((n, f) => n + f.fit + f.tail, 0) >= 3
          && backing.reduce((n, f) => n + strength(f), 0) >= SHUFFLE_MIN && new Set(backing.flatMap((f) => f.values)).size >= 3;
        return solo || pooled;
      };
      const ranked = [...candidates.values()].map((m) => {
        const fits = editable.map((c) => [c.key, fitOf(c.key, m)]).filter(([, f]) => f && f.changed);
        return { m, fits, score: fits.reduce((n, [, f]) => n + strength(f), 0) };
      }).sort((a, b) => b.score - a.score);
      for (const { m, fits } of ranked) {
        const free = fits.filter(([key]) => !shifted.has(key));
        if (!free.length || !taken(free.map(([, f]) => f))) continue;
        moves.push(m);
        for (const [key, f] of free) shifted.set(key, f);
      }
      if (shifted.size) {
        let cells = 0;
        for (const [key, m] of shifted) {
          m.cells.forEach((x) => shuffled.add(`${x.markerId}|${key}`));
          cells += m.cells.length;
        }
        let typedRows = 0;
        const syncedCol = new Set(scope.columns.map((c) => colOfKey.get(c.key)).filter((c) => c != null));
        for (const m of moves.filter((mm) => mm.by > 0)) {
          const keys = [...shifted].filter(([, v]) => v.by === m.by && v.k === m.k).map(([key]) => key);
          // A tail row is cleared only when all it holds is values this move
          // pushed there (Survey's own stamp columns aside).
          const tails = [];
          for (let r = lastItem + 1; r <= lastItem + m.by && tailRow(r); r += 1) {
            const row = rows[r] || [];
            const from = atRow.get(r - m.by);
            if (!from || r - m.by < m.k) break;
            const pm = row.some((c, i) => !isBlankCell(c) && !syncedCol.has(i));
            const stray = editable.some((c) => !isBlankCell(row[colOfKey.get(c.key)]) && (!keys.includes(c.key) || getFp(fpsAt(r), c.key) !== getFp(from.fields, c.key)));
            if (pm || stray) break;
            tails.push(r);
          }
          // A new item a PM typed in the gap (its name in a moved Item cell).
          const typed = keys.includes('item') ? live.filter((x) => x.r >= m.k && x.r < m.k + m.by && !isBlankCell(x.row[colOfKey.get('item')])
            && getFp(x.sheetFps, 'item') !== getFp(x.fields, 'item')) : [];
          tails.forEach((r, i) => {
            const row = rows[r] || [];
            const from = typed[i];
            for (const column of scope.columns) {
              if (column.key === 'rowId' || !colOfKey.has(column.key)) continue;
              const col = colOfKey.get(column.key);
              const want = from && keys.includes(column.key) && !isBlankCell(from.row[col]) ? from.row[col] : '';
              if (cellText(want) !== cellText(row[col] ?? '')) writeCell(r, column.key, want, row[col] ?? null);
            }
            if (from) typedRows += 1;
            shiftedRows.add(r);
          });
        }
        const heads = editable.filter((c) => shifted.has(c.key)).map((c) => `"${c.header}"`);
        const list = heads.length > 1 ? `${heads.slice(0, -1).join(', ')} and ${heads[heads.length - 1]}` : heads[0];
        notice({ scopeId: scope.scopeId, message: `Cells in ${list} in "${sheet.title}" were inserted or deleted on their own, apart from the rest of each row, so values moved onto other markers' rows. Survey put each value back on its own marker (${cells} ${cells === 1 ? 'cell' : 'cells'})${typedRows ? `, and moved the new ${typedRows === 1 ? 'row' : 'rows'} typed in the gap under the list` : ''}. To add or remove a marker's row, insert or delete the entire row.` });
      }

      // Cells deleted or inserted sideways in some rows ("Shift cells left"
      // or "right"; real Excel 11-14): the rest of each such row slides into
      // the next columns, so a note lands in Entity, a label in Locked?, and
      // the cells they left read as cleared (3 notes and labels were wiped in
      // the app). Seen as a row whose changed cells hold, each, the row's own
      // value from `by` columns to the right (deleted) or left (inserted).
      // Each value goes back to its own column; one pushed past the list's
      // last column into an unheaded one is cleared.
      const synced = scope.columns.filter((c) => c.key !== 'rowId' && colOfKey.has(c.key))
        .map((c) => ({ key: c.key, col: colOfKey.get(c.key), editable: columnIsEditable(c) })).sort((a, b) => a.col - b.col);
      const atCol = new Map(synced.map((c) => [c.col, c]));
      const lastCol = synced.length ? synced[synced.length - 1].col : -1;
      const header = rows[headerAt] || [];
      let sideRows = 0; let sideCells = 0;
      for (const x of rowsMoved ? [] : live) {
        const changed = editable.filter((c) => usable(x, c.key) && getFp(x.sheetFps, c.key) !== getFp(x.fields, c.key) && !shuffled.has(`${x.markerId}|${c.key}`));
        if (!changed.length) continue;
        const c0 = Math.min(...changed.map((c) => colOfKey.get(c.key)));
        // An unheaded cell past the last column holding the row's own value
        // from `by` columns to its left: pushed out by inserted cells.
        const pushedOut = (by) => {
          const cols = [];
          for (let col = lastCol + 1; by < 0 && col <= lastCol - by; col += 1) {
            const src = atCol.get(col + by);
            const v = x.row[col];
            if (!src || src.col < c0 || !src.editable || !usable(x, src.key) || isBlankCell(v) || cellText(header[col]).trim()) continue;
            if (printOf(cellText(v)) === getFp(x.fields, src.key)) cols.push(col);
          }
          return cols;
        };
        for (const by of [1, 2, 3, -1, -2, -3]) {
          let explained = 0; let filled = 0; let ok = true;
          for (const c of synced) {
            if (c.col < c0 || !c.editable) continue;
            const was = getFp(x.fields, c.key);
            const now = getFp(x.sheetFps, c.key);
            const from = c.col + by;
            let expect;
            if (by < 0 && from < c0) expect = printOf(''); // the inserted blank cells
            else if (atCol.has(from)) {
              if (!atCol.get(from).editable || !usable(x, atCol.get(from).key)) continue;
              expect = getFp(x.fields, atCol.get(from).key);
            } else if (by > 0 && from > lastCol && !cellText(header[from]).trim()) expect = printOf(''); // pulled in from past the list: most often blank
            else continue; // from a column outside the list: unknown
            if (now !== expect) { ok = false; break; }
            if (now !== was) { explained += 1; if (!isBlankCell(x.row[c.col])) filled += 1; }
          }
          const out = ok ? pushedOut(by) : [];
          explained += out.length; filled += out.length;
          if (!ok || explained < 2 || !filled) continue;
          const back = changed.filter((c) => colOfKey.get(c.key) >= c0);
          back.forEach((c) => shuffled.add(`${x.markerId}|${c.key}`));
          sideRows += 1; sideCells += back.length;
          // Pushed past the last column (inserted): an unheaded cell holding
          // the row's own value goes blank.
          for (const col of out) {
            const v = x.row[col];
            plan.cellWrites.push({ sheetId: sheet.sheetId, title: sheet.title, row: x.r, col, value: '', headerRow: headerAt });
            plan.verify.push({ sheetId: sheet.sheetId, title: sheet.title, row: x.r, col, expect: v });
          }
          break;
        }
      }
      if (sideRows) {
        notice({ scopeId: scope.scopeId, message: `Cells in ${sideRows === 1 ? 'a row' : `${sideRows} rows`} of "${sheet.title}" were deleted or inserted sideways, so values slid into other columns. Survey put each value back in its own column (${sideCells} cells). To clear a value, select it and press Delete.` });
      }

      for (const column of rowsMoved ? [] : editable) {
        const key = column.key;
        if (shifted.has(key)) continue;
        const moved = live.filter((x) => {
          const was = getFp(x.fields, key);
          if (was == null || isLegacyPrint(was) || isCellError(x.row[colOfKey.get(key)])) return false;
          return getFp(x.sheetFps, key) !== was;
        });
        // Three cells are enough when the whole column now reads in order,
        // blanks last, and it holds four or more different values (never a
        // Y / N column).
        const whole = live.filter((x) => usable(x, key)).map((x) => x.row[colOfKey.get(key)]);
        const firstBlank = whole.findIndex((v) => isBlankCell(v));
        const wholeSorted = () => (firstBlank < 0 || whole.slice(firstBlank).every((v) => isBlankCell(v)))
          && new Set(whole.filter((v) => !isBlankCell(v)).map((v) => cellText(v))).size >= 4 && inSortOrder(whole)
          && moved.filter((x) => !isBlankCell(x.row[colOfKey.get(key)])).length >= 2;
        if (moved.length < SHUFFLE_MIN && !(moved.length === 3 && wholeSorted())) continue;
        const tally = new Map();
        for (const x of moved) tally.set(getFp(x.fields, key), (tally.get(getFp(x.fields, key)) || 0) + 1);
        let same = true;
        for (const x of moved) {
          const fp = getFp(x.sheetFps, key);
          const n = tally.get(fp) || 0;
          if (!n) { same = false; break; }
          tally.set(fp, n - 1);
        }
        if (!same || !inSortOrder(moved.map((x) => x.row[colOfKey.get(key)]))) continue;
        moved.forEach((x) => shuffled.add(`${x.markerId}|${key}`));
        notice({ scopeId: scope.scopeId, message: `"${column.header}" in "${sheet.title}" was sorted by itself, apart from the rest of each row, so Survey put each value back on its own marker (${moved.length} cells). To sort the list, select all of it first.` });
      }
    }

    const appendRows = [];
    const appendedIds = []; // the ids of appendRows, in order
    // Rows that are not items (a totals line, a heading): new items go above
    // the ones after the last item, so a totals line stays last.
    const summaryRows = [];
    for (let r = headerAt + 1; r < rows.length; r += 1) {
      const row = rows[r] || [];
      if (!ids.has(r)) continue; // blank
      if (shiftedRows.has(r)) continue; // put back where it was typed; read next round
      const parsed = ids.get(r);
      const token = cellText(row[rowIdCol]).trim();
      let markerId = parsed?.markerId ?? null;

      // A row pasted here from another category's tab: left alone.
      if (markerId && parsed.scopeId !== scope.scopeId) {
        next.problems.push({ scopeId: scope.scopeId, message: `${where(r)}: this row belongs to another category's tab, so it was left alone.` });
        continue;
      }
      // The heading row again inside the list (pasted, or left by a move
      // back on top that stopped half way): a heading, never a new item.
      if (!markerId && repeatsHeader(row)) continue;
      // A second copy of an item's row: a new item from the sheet (below),
      // once it has a name of its own. A copy still named as its item is
      // rows pasted over other items' rows, often undone a moment later
      // (real Excel 11-14: the undo left three twin items in the app), so it
      // waits for its own name.
      if (markerId && ownRow.get(markerId) !== r) {
        const twinOf = markers[markerId];
        const typed = colOfKey.has('item') ? cellText(row[colOfKey.get('item')]).trim().toLowerCase() : '';
        if (twinOf && typed && typed === String(twinOf.name || '').trim().toLowerCase()) {
          next.problems.push({ markerId, scopeId: scope.scopeId, message: `${where(r)} is a copy of the "${twinOf.name}" row, so it was not added. Rename it to add it as a new marker.` });
          continue;
        }
        markerId = null;
      }

      const marker = markerId ? markers[markerId] : null;
      // The row Survey just added for a tech's item, the item deleted (or
      // moved to another category) in the app since, and a new name typed or
      // saved late over it: the PM's own new row, holding only what the PM
      // typed (as the takeover split below), not a kept row of the item that
      // never reaches the app. Also when an earlier round kept the row for a
      // part of that save that landed first.
      let pmKeys = null;
      if (markerId && (!marker || !inThisScope(marker))) pmKeys = typedOverNewRow(markerId, row);
      if (pmKeys) {
        delete next.tombstones[markerId];
        next.notices = next.notices.filter((n) => n.markerId !== markerId);
        if (!marker) {
          delete next.recentWrites[`${markerId}|+row`];
          delete nextBaseline[markerId];
          next.gone[markerId] = nowIso;
        }
        markerId = null;
      }
      const tomb = markerId ? next.tombstones[markerId] : null;
      if (tomb && (typeof tomb !== 'object' || tomb.scopeId === scope.scopeId)) {
        if (!marker) {
          // Deleted in the app, row kept on purpose. The PM still typing in
          // it starts the kept-row note's half hour again (nothing of it
          // reaches Survey, and the panel says why).
          const print = keptRowPrint(row);
          if (typeof tomb === 'object' && tomb.print !== print) {
            next.tombstones[markerId] = { ...tomb, print };
            if (tomb.print) keptRowNotice(markerId, row, r);
          }
          continue;
        }
        if (!inThisScope(marker)) {
          next.problems.push({ markerId, scopeId: scope.scopeId, message: `${where(r)}: "${marker.name || 'An item'}" moved to another category in Survey. This row was kept because it had changes made in the sheet; copy them across and delete the row.` });
          continue;
        }
        delete next.tombstones[markerId]; // the delete was undone: the row is its own again
        next.notices = next.notices.filter((n) => n.markerId !== markerId);
      }

      // A valid Row ID of an item deleted in the app whose row we removed: a
      // sheet put back from its version history. Left alone, never re-made.
      if (markerId && !marker && next.gone[markerId]) {
        next.problems.push({ markerId, scopeId: scope.scopeId, message: `${where(r)}: this row's item was deleted in Survey, so the row was left alone.` });
        continue;
      }
      // A valid Row ID with no marker and no baseline: the round that wrote it
      // stopped before the new marker was saved. Make the marker under that id.
      const recreate = markerId && !marker && !nextBaseline[markerId] && !plan.markerWrites[markerId];
      if (markerId && !marker && !recreate) {
        // Deleted in the app. Remove the row only if nobody changed it in the
        // sheet and it holds nothing of the sheet's own (a column the PM added).
        const base = nextBaseline[markerId];
        if (base) {
          if ((await sheetChanges(row, base.fields)) > 0 || hasOwnData(row)) {
            // Baseline kept, so an undo of the delete picks the row up again.
            next.tombstones[markerId] = { at: nowIso, scopeId: scope.scopeId, print: keptRowPrint(row) };
            keptRowNotice(markerId, row, r);
          } else {
            plan.deletes.push({ sheetId: sheet.sheetId, title: sheet.title, row: r, token, rowIdCol, listCols, ownCols });
            plan.summary.deleted += 1;
            delete nextBaseline[markerId];
            next.gone[markerId] = nowIso;
          }
        }
        continue;
      }

      if (markerId && marker && !inThisScope(marker)) {
        // Moved to another category in the app: its new tab gets a row (it
        // has none there), and this one goes, unless the sheet changed it or
        // it holds the PM's own columns; then it stays and says so.
        const base = baseline[markerId];
        const changed = base && base.scopeId === scope.scopeId && (await sheetChanges(row, base.fields)) > 0;
        if (changed || hasOwnData(row)) {
          next.tombstones[markerId] = { at: nowIso, scopeId: scope.scopeId };
          next.problems.push({ markerId, scopeId: scope.scopeId, message: `${where(r)}: "${marker.name || 'An item'}" moved to another category in Survey. This row was kept because it had changes made in the sheet; copy them across and delete the row.` });
          continue;
        }
        plan.verify.push({ sheetId: sheet.sheetId, title: sheet.title, row: r, col: rowIdCol, token });
        plan.deletes.push({ sheetId: sheet.sheetId, title: sheet.title, row: r, token, rowIdCol, listCols, ownCols });
        plan.summary.deleted += 1;
        continue;
      }
      if (markerId && marker && !seenMarkers.has(markerId)) {
        seenMarkers.add(markerId);
        delete next.removedInSheet[markerId];
        plan.verify.push({ sheetId: sheet.sheetId, title: sheet.title, row: r, col: rowIdCol, token });
        await mergeRow({ markerId, marker, row, r });
        continue;
      }

      // No valid Row ID, or a second copy of a row: a new item from the sheet.
      // It needs a name: a heading or a totals line typed in another column
      // is not an item.
      const itemCol = colOfKey.get('item');
      if (!recreate && itemCol != null && isBlankCell(row[itemCol])) {
        summaryRows.push(r);
        // An Excel table's Total Row says "Total" in its first column, which
        // is Survey's hidden Row ID: a totals line, not a row to report.
        const first = row.find((c) => !isBlankCell(c));
        if (!TOTALS_LABEL.test(cellText(first).trim())) {
          next.problems.push({ scopeId: scope.scopeId, message: `${where(r)} has no "${scope.columns.find((c) => c.key === 'item')?.header || 'Item'}", so it was not brought in.` });
        }
        continue;
      }
      const near = !recreate && !parsed && token ? await tokenMatch(token) : null;
      if (near) {
        seenMarkers.add(near);
        delete next.removedInSheet[near];
        await mergeRow({ markerId: near, marker: markers[near], row, r });
        writeCell(r, 'rowId', await tokenFor(near, scope.scopeId), row[rowIdCol]);
        rowIdsMatched += 1;
        continue;
      }
      const lost = !parsed && itemCol != null ? lostByName.get(cellText(row[itemCol]).trim().toLowerCase()) : null;
      if (!recreate && lost?.length === 1 && markers[lost[0]] && !seenMarkers.has(lost[0])) {
        const found = lost[0];
        lostByName.delete(cellText(row[itemCol]).trim().toLowerCase());
        seenMarkers.add(found);
        delete next.removedInSheet[found];
        await mergeRow({ markerId: found, marker: markers[found], row, r });
        writeCell(r, 'rowId', await tokenFor(found, scope.scopeId), row[rowIdCol]);
        notice({ markerId: found, scopeId: scope.scopeId, message: `${where(r)}: its Row ID was changed, so Survey matched it to "${markers[found].name}" by name and put the Row ID back.` });
        continue;
      }
      // "Total", "Grand total", "Subtotal", "Sum"... typed under the items,
      // with no Row ID: the PM's own totals line, not an item.
      if (!token && itemCol != null && TOTALS_LABEL.test(cellText(row[itemCol]).trim())) {
        summaryRows.push(r);
        continue;
      }
      if (!recreate && newRowsLeft <= 0) { newRowsWaiting += 1; continue; }
      if (!recreate) newRowsLeft -= 1;
      const id = recreate ? markerId : newMarkerId();
      const conv = {};
      const fresh = {
        id,
        name: '',
        moduleId: scope.moduleId,
        categoryId: scope.categoryId,
        checklistResponses: {},
        note: {},
        changedBy: sheetEditor,
        changedDate: nowIso,
        pageNumber: null,
        bounds: null,
        source: 'sheet',
      };
      for (const column of scope.columns) {
        if (!columnIsEditable(column) || !colOfKey.has(column.key)) continue;
        // The tech's own cells left in a row the PM took over: not the PM's,
        // so cleared below rather than copied.
        if (pmKeys && !pmKeys.has(column.key)) { conv[column.key] = null; continue; }
        const c = sheetCellToApp(layout, column, cellOf(row, column, colOfKey.get(column.key)));
        if (c.error) {
          next.problems.push({ markerId: id, scopeId: scope.scopeId, message: `${where(r)}: ${c.error}` });
          continue;
        }
        conv[column.key] = c;
        applyFieldToMarker(fresh, column.key, c, nowIso);
      }
      if (!fresh.name) fresh.name = 'New item';
      plan.markerWrites[id] = fresh;
      plan.summary.created += 1;
      const rec = appRecordOf(fresh, scope, layout);
      nextBaseline[id] = { scopeId: scope.scopeId, fields: fieldPrintsOf(rec) };
      // The row gets its Row ID, and the app's own cells (dates, tidied values).
      plan.verify.push({ sheetId: sheet.sheetId, title: sheet.title, row: r, col: rowIdCol, token });
      if (!recreate && itemCol != null) {
        plan.verify.push({ sheetId: sheet.sheetId, title: sheet.title, row: r, col: itemCol, expect: row[itemCol] ?? null });
      }
      if (!recreate) writeCell(r, 'rowId', await tokenFor(id, scope.scopeId), row[rowIdCol]);
      seenMarkers.add(id);
      for (const column of scope.columns) {
        if (column.key === 'rowId' || !colOfKey.has(column.key)) continue;
        if (columnIsEditable(column) && conv[column.key] === undefined) continue; // a bad value stays for the person to fix
        const was = row[colOfKey.get(column.key)];
        const want = sheetWant(column.key, cellValueFor(scope, column.key, rec), was);
        if (!cellSays(row, column.key, want)) writeCell(r, column.key, want, was);
      }
    }

    // Markers of this category with no row.
    for (const markerId of markersByScope.get(scope.scopeId) || []) {
      if (seenMarkers.has(markerId)) continue;
      const base = nextBaseline[markerId];
      const putBack = next.choices[markerId] === 'putBack';
      if (base && base.scopeId === scope.scopeId && !putBack) {
        // Deleted in the sheet: never delete the marker; list it.
        if (!next.removedInSheet[markerId]) next.removedInSheet[markerId] = { at: nowIso, name: String(markers[markerId]?.name || '') };
        continue;
      }
      delete next.removedInSheet[markerId];
      delete next.choices[markerId];
      delete next.tombstones[markerId];
      const { out, rec } = await rowFor(markerId, markers[markerId]);
      appendRows.push(out);
      appendedIds.push(markerId);
      nextBaseline[markerId] = { scopeId: scope.scopeId, fields: fieldPrintsOf(rec) };
      seenMarkers.add(markerId);
      plan.summary.appended += 1;
      if (scopesWithItems.has(scope.scopeId)) next.recentWrites[`${markerId}|+row`] = { t: now.getTime() };
    }
    const notItems = new Set(summaryRows);
    let lastItemRow = headerAt;
    for (const r of ids.keys()) if (!notItems.has(r) && r > lastItemRow) lastItemRow = r;
    // Only a line just under the items (two blank rows at most) is their
    // totals line. A note a PM typed far below (Z400) is not: new items
    // inserted above it landed at row 400 (real Excel 11-10).
    if (rowIdsMatched) {
      notice({ scopeId: scope.scopeId, message: `${rowIdsMatched === 1 ? 'A hidden Row ID' : `${rowIdsMatched} hidden Row IDs`} in "${sheet.title}" changed (Find and Replace changes them too), so Survey matched ${rowIdsMatched === 1 ? 'the row' : 'each row'} to its own marker and put the Row ID back.` });
    }
    const firstSummary = summaryRows.filter((r) => r > lastItemRow && r <= lastItemRow + 3).sort((a, b) => a - b)[0];
    if (appendRows.length && lateSaves) {
      next.recentAppends = [...next.recentAppends, {
        scopeId: scope.scopeId, t: now.getTime(), n: appendRows.length, last: appendedIds[appendedIds.length - 1],
        // Put above the PM's totals line: the row under it is that line,
        // never a PM's typed row (see shiftedRows).
        ...(firstSummary != null ? { above: true } : {}),
      }].slice(-RECENT_APPENDS_MAX);
    }
    if (appendRows.length) {
      plan.appends.push({
        sheetId: sheet.sheetId, title: sheet.title, rows: appendRows, width, listCols, ownCols,
        textCols: scope.columns.filter((c) => isTextColumn(c) && colOfKey.has(c.key)).map((c) => colOfKey.get(c.key)),
        wrapCols: colOfKey.has('notes') ? [colOfKey.get('notes')] : [],
        headerRow: headerAt,
        ...(firstSummary != null ? { before: firstSummary } : {}),
      });
    }

    // ---- one matched row -------------------------------------------------
    async function mergeRow({ markerId, marker, row, r }) {
      let base = nextBaseline[markerId]?.fields || null;
      const storedBase = base;
      const appRec = appRecordOf(marker, scope, layout);
      const appFps = fieldPrintsOf(appRec);
      const sheetRec = sheetRecordOf(row, appRec);
      const sheetFps = fieldPrintsOf(sheetRec);
      const keys = scope.columns.filter((c) => c.key !== 'rowId').map((c) => c.key);
      // Fields saved in the old format are compared in it until rewritten.
      const legacyKeys = base ? keys.filter((k) => isLegacyPrint(getFp(base, k))) : [];
      if (legacyKeys.length) {
        const oldApp = (await computeRowFingerprints(appRec)).fieldFingerprints;
        const oldSheet = (await computeRowFingerprints(sheetRec)).fieldFingerprints;
        for (const k of legacyKeys) { setFp(appFps, k, getFp(oldApp, k)); setFp(sheetFps, k, getFp(oldSheet, k)); }
      }
      // Fields the sheet does not show (column deleted, read-only, or a
      // formula showing an error) count as unchanged there, so only the app's
      // change to them is kept.
      const sheetSide = JSON.parse(JSON.stringify(sheetFps));
      const errorKeys = new Set();
      // A cell that would not keep Survey's last write (merged cells) and is
      // still blank: blank is not the PM clearing it, so it counts as
      // unchanged and is not written again. Once it holds a value it syncs.
      // A cell someone merged into a cell above or to its left reads blank
      // too (Google keeps only the top-left value; real Google 11-15: merging
      // two Notes cells wiped the lower note in the app): the same, from the
      // first round, without waiting for a write to bounce off it.
      const stuckKeys = new Set();
      // Cells that were stuck under a merge and are now confirmed unmerged by
      // the merge map: their leftover blank is not a sheet clear, so Survey
      // writes its saved value back into the now-writable cell (#2016).
      const unstuckKeys = new Set();
      // `waitCells`: blanks the file itself does not show yet (round.js
      // readMerges: Excel's saved file can trail what Graph reads by a minute
      // or two), so whether they were cleared or merged away is not known:
      // left as they were for this round, nothing written or taken.
      const waitKeys = new Set();
      for (const key of keys) {
        const flag = `${markerId}|${key}`;
        const col = colOfKey.get(key);
        if (col != null && waitCells?.has(`${sheet.sheetId}|${r}|${col}`) && isBlankCell(row[col]) && !next.stuck[flag]) {
          stuckKeys.add(key);
          waitKeys.add(key);
          continue;
        }
        if (col != null && coveredByMerge(r, col)) next.stuck[flag] = true;
        if (!next.stuck[flag]) continue;
        if (colOfKey.has(key) && isBlankCell(row[colOfKey.get(key)])) {
          if (hasMerges && col != null && !coveredByMerge(r, col)) {
            delete next.stuck[flag];
            unstuckKeys.add(key);
          } else {
            stuckKeys.add(key);
          }
        } else {
          delete next.stuck[flag];
        }
      }
      for (const key of keys) {
        const column = scope.columns.find((c) => c.key === key);
        const errored = colOfKey.has(key) && isCellError(row[colOfKey.get(key)]);
        if (errored) errorKeys.add(key);
        if (stuckKeys.has(key) || unstuckKeys.has(key)) {
          setFp(sheetSide, key, base ? getFp(base, key) : getFp(appFps, key));
          continue;
        }
        if (base && shuffled.has(`${markerId}|${key}`)) {
          setFp(sheetSide, key, getFp(base, key)); // sorted apart from its row: the app's goes back
          continue;
        }
        // A column added this round is blank in the sheet: nothing changed
        // there yet. Nor in a blank cell of a column that came back.
        const backBlank = backKeys.has(key) && isBlankCell(row[colOfKey.get(key)]);
        if (!columnIsEditable(column) || !colOfKey.has(key) || addedKeys.has(key) || errored || backBlank) {
          setFp(sheetSide, key, base ? getFp(base, key) : getFp(appFps, key));
        }
      }
      // The sheet blanked a filled answer the app has not changed since both
      // last agreed: counted, and held or put back (see eraseModeOf).
      const heldKeys = new Set();
      // Every cell of the row cleared, its name too (the row selected and
      // Delete pressed, the hidden Row ID column left out): a marker taken
      // out, not a marker with no name and no answers. Like a deleted row
      // it never wipes the field's work: its values go back, and the panel
      // says to delete the whole row to remove it.
      const rowCleared = base && colOfKey.has('item') && scope.columns.every((c) => c.key === 'rowId' || !columnIsEditable(c) || !colOfKey.has(c.key) || isBlankCell(row[colOfKey.get(c.key)]))
        && keys.some((key) => key !== 'item' && colOfKey.has(key) && columnIsEditable(scope.columns.find((c) => c.key === key)) && !isBlankCell(cellValueFor(scope, key, appRec)));
      if (rowCleared) clearedRows.push(r);
      if (base) {
        for (const key of keys) {
          const column = scope.columns.find((c) => c.key === key);
          if (stuckKeys.has(key) || unstuckKeys.has(key) || errorKeys.has(key) || addedKeys.has(key) || !columnIsEditable(column) || !colOfKey.has(key)) continue;
          if (!isBlankCell(row[colOfKey.get(key)]) || isBlankCell(cellValueFor(scope, key, appRec))) continue;
          if (getFp(appFps, key) !== getFp(base, key) || getFp(sheetSide, key) === getFp(base, key)) continue;
          // A blank Item cell is never a rename to nothing: the app's name
          // goes back (real Excel 11-12: a PM cleared the Item column of an
          // 8-item tab, under BIG_ERASE, and every item lost its name).
          if (key === 'item' || rowCleared) {
            setFp(sheetSide, key, getFp(base, key));
            continue;
          }
          erasing += 1;
          erased.push({ sheetId: sheet.sheetId, row: r, col: colOfKey.get(key) });
          const eraseMode = eraseModeOf(scope.scopeId);
          if (eraseMode === 'hold' || eraseMode === 'restore') setFp(sheetSide, key, getFp(base, key));
          if (eraseMode === 'hold') {
            heldKeys.add(key);
            held += 1;
            heldItems.add(markerId);
            heldScopes.add(scope.scopeId);
          }
        }
      }
      // A PM's new row saved late over the row Survey had just appended for
      // a field tech's item (NEW_ROW_TAKEOVER_MS): the cells the PM typed
      // become a new item in the next row, and the tech's values go back.
      const rowWatch = next.recentWrites[`${markerId}|+row`];
      const rowFresh = !!rowWatch && now.getTime() - Number(rowWatch.t) <= rowWindowMs;
      if (base && rowFresh && colOfKey.has('item')) {
        const fresh = rowWatch;
        const typedName = cellText(row[colOfKey.get('item')]).trim();
        if (fresh && !fresh.took && typedName
          && getFp(sheetSide, 'item') !== getFp(base, 'item') && getFp(sheetSide, 'item') !== getFp(appFps, 'item')) {
          // Every cell the PM typed, even one the tech changed in the app
          // meanwhile (say a rename): the tech's item keeps the app's values.
          const typedKeys = keys.filter((k) => {
            const column = scope.columns.find((c) => c.key === k);
            return columnIsEditable(column) && colOfKey.has(k) && !errorKeys.has(k)
              && getFp(sheetSide, k) !== getFp(base, k);
          });
          const id = newMarkerId();
          const item = {
            id, name: '', moduleId: scope.moduleId, categoryId: scope.categoryId, checklistResponses: {}, note: {},
            changedBy: sheetEditor, changedDate: nowIso, pageNumber: null, bounds: null, source: 'sheet',
          };
          for (const k of typedKeys) {
            const column = scope.columns.find((c) => c.key === k);
            const conv = sheetCellToApp(layout, column, cellOf(row, column, colOfKey.get(k)));
            if (conv.error) { next.problems.push({ markerId: id, scopeId: scope.scopeId, message: `${where(r)}: ${conv.error}` }); continue; }
            applyFieldToMarker(item, k, conv, nowIso);
          }
          if (!item.name) item.name = typedName;
          plan.markerWrites[id] = item;
          plan.summary.created += 1;
          const made = await rowFor(id, item);
          appendRows.push(made.out);
          appendedIds.push(id);
          plan.summary.appended += 1;
          nextBaseline[id] = { scopeId: scope.scopeId, fields: fieldPrintsOf(made.rec) };
          seenMarkers.add(id);
          next.recentWrites[`${id}|+row`] = { t: now.getTime() };
          for (const k of typedKeys) setFp(sheetSide, k, getFp(base, k));
          // Still watched (the rest of that save may land later), but split once.
          next.recentWrites[`${markerId}|+row`] = { ...fresh, took: true };
          notice({ markerId: id, scopeId: scope.scopeId, message: `${where(r)}: "${typedName}" was typed into the row Survey had just filled with "${String(marker.name || '')}" for a field tech. Both are kept: "${typedName}" is now its own item, in a new row lower down.` });
        }
      }
      // A late save landing on a cell Survey just wrote, while the app still
      // holds what Survey wrote: compared against the value from before
      // Survey's write, so it is held as a conflict (and stays held, since the
      // baseline keeps that value) instead of replacing the app's value.
      if (base && (lateSaves || rowFresh)) {
        let copied = false;
        // Cells of a row Survey appended count as written over a blank cell,
        // so a late PM value on a filled one (a note typed into that empty
        // row) is held too; on a cell Survey left blank it just comes in.
        const blankPrints = rowFresh ? fieldPrintsOf({}) : null;
        for (const key of keys) {
          let w = next.recentWrites[`${markerId}|${key}`];
          if (!w && blankPrints && getFp(base, key) !== getFp(blankPrints, key)) w = { wrote: getFp(base, key), was: getFp(blankPrints, key) };
          if (!w) continue;
          const wrote = getFp(base, key);
          if (w.wrote !== wrote || getFp(appFps, key) !== wrote) continue;
          const sheetNow = getFp(sheetSide, key);
          if (sheetNow === wrote || sheetNow === (w.was ?? null)) continue;
          if (!copied) { base = JSON.parse(JSON.stringify(base)); copied = true; }
          setFp(base, key, w.was ?? null);
        }
      }
      if (base) {
        let copied = false;
        for (const key of keys) {
          const flag = `${markerId}|${key}`;
          const u = next.undoWatch[flag];
          if (!u) continue;
          const sheetNow = getFp(sheetSide, key);
          const agreed = getFp(base, key);
          if (sheetNow === agreed) continue;
          // Changed in the sheet to anything else: a new edit, not an undo.
          if (sheetNow !== u.before) { delete next.undoWatch[flag]; continue; }
          delete next.undoWatch[flag];
          // Nothing changed in the app since the pull (a plain undo), or the
          // app changed it again this round (a plain clash): as usual.
          if (agreed === u.pulled || getFp(appFps, key) !== agreed) continue;
          if (!copied) { base = JSON.parse(JSON.stringify(base)); copied = true; }
          setFp(base, key, u.pulled);
        }
      }
      // The row went back to an older copy of itself: its Changed By / Changed
      // Date cells, which only Survey writes, hold something else now, along
      // with values Survey had written since (Google's "Restore this version",
      // OneDrive's "Restore", an old copy of the row pasted back; found 11-15).
      // Those values are not the PM's edits: the app keeps its newer ones and
      // each waits as a choice instead of quietly undoing a field tech's work.
      if (base && !rowFresh) {
        // Only when the app has not changed the item since both sides last
        // agreed: then the stamp cells hold exactly what Survey wrote, unless
        // someone put other ones there.
        const appSame = keys.every((k) => getFp(appFps, k) === getFp(base, k));
        const stampMoved = (k) => colOfKey.has(k) && !isBlankCell(row[colOfKey.get(k)])
          && !sameCell(row[colOfKey.get(k)], cellValueFor(scope, k, appRec));
        // A restore puts back stamps Survey wrote: an earlier Changed Date, or
        // a Changed By some item carries. A PM typing their own initials or
        // today's date there beside an edit is not one (real-world habit:
        // the edit came in held, with a wrong "older copy" line).
        // The same day written another way (a date cell, not Survey's text) has not moved.
        const dateMoved = stampMoved('changedDate') && !sameStampDay(row[colOfKey.get('changedDate')], appRec.changedDate);
        const dateBack = dateMoved && stampDayBefore(row[colOfKey.get('changedDate')], appRec.changedDate);
        const byBack = stampMoved('changedBy') && (!dateMoved || dateBack)
          && knownChangedBy().has(normLabel(row[colOfKey.get('changedBy')]))
          && !editorLabels.has(normLabel(row[colOfKey.get('changedBy')]));
        const stampBack = appSame && (dateBack || byBack);
        if (stampBack) {
          let held = 0;
          for (const key of keys) {
            if (STAMP_KEYS.includes(key) || key === 'item') continue;
            const column = scope.columns.find((c) => c.key === key);
            if (!columnIsEditable(column) || !colOfKey.has(key) || errorKeys.has(key) || stuckKeys.has(key)) continue;
            if (getFp(sheetSide, key) === getFp(base, key) || getFp(appFps, key) !== getFp(base, key)) continue;
            if (!held) base = JSON.parse(JSON.stringify(base));
            setFp(base, key, OLDER_COPY_PRINT);
            held += 1;
          }
          if (held) notice({ markerId, scopeId: scope.scopeId, message: `${where(r)}: "${String(marker.name || '')}" went back to an older copy of its row (its Changed By and Changed Date went back too, as after restoring an earlier version), so Survey kept the app's newer ${held === 1 ? 'value' : 'values'} and ${held === 1 ? 'it waits' : 'they wait'} for you to choose.` });
        }
      }
      const { conflictFields, excelChangedFields, appChangedFields } = detectFieldConflicts({
        baseline: base || {},
        appNow: appFps,
        excelIn: sheetSide,
      });
      // The tracking cells, which the Excel import's field list (shared with
      // the app, so left as it is) does not know: the same rule, here.
      for (const k of TRACKING_KEYS) {
        const was = base?.[k];
        const appSide = appFps[k] !== was;
        const sheetSideChanged = sheetSide[k] !== was;
        if (appSide) appChangedFields.push(k);
        if (sheetSideChanged) excelChangedFields.push(k);
        if (appSide && sheetSideChanged && appFps[k] !== sheetSide[k]) conflictFields.push(k);
      }
      const appChangedSet = new Set(appChangedFields);
      const rawChoice = next.choices[markerId];
      const choiceSide = typeof rawChoice === 'string' ? rawChoice : rawChoice?.side;
      // Bind a conflict choice to the exact field keys and values shown on the
      // card so an unseen or changed conflict stays open for review (#2013).
      const chosenFields = Array.isArray(rawChoice?.fields)
        ? rawChoice.fields
        : (Array.isArray(state.conflicts?.[markerId]?.fields) ? state.conflicts[markerId].fields : null);
      const conflicts = new Set(conflictFields.filter((k) => keys.includes(k)));
      const fromSheet = new Set(excelChangedFields.filter((k) => keys.includes(k) && !conflicts.has(k)));
      if (choiceSide === 'app' || choiceSide === 'sheet') {
        const reviewed = new Map((chosenFields || []).filter((f) => f && typeof f.key === 'string').map((f) => [f.key, f]));
        for (const k of [...conflicts]) {
          const shown = reviewed.get(k);
          if (!shown) continue;
          const appShown = displayOf(getField(appRec, k));
          const sheetShown = displayOf(row[colOfKey.get(k)]);
          if ('app' in shown && shown.app !== appShown) continue;
          if ('sheet' in shown && shown.sheet !== sheetShown) continue;
          if ('appSig' in shown && shown.appSig !== textSig(getField(appRec, k))) continue;
          if ('sheetSig' in shown && shown.sheetSig !== textSig(row[colOfKey.get(k)])) continue;
          if (choiceSide === 'sheet') fromSheet.add(k);
          conflicts.delete(k);
        }
      }
      if (rawChoice) delete next.choices[markerId]; // a 'putBack' is done once the row is here

      const updated = JSON.parse(JSON.stringify(marker));
      const bad = new Set();
      const pulledKeys = new Set();
      let appChanged = false;
      for (const key of fromSheet) {
        const column = scope.columns.find((c) => c.key === key);
        const conv = sheetCellToApp(layout, column, cellOf(row, column, colOfKey.get(key)));
        if (conv.error) {
          bad.add(key);
          next.problems.push({ markerId, scopeId: scope.scopeId, message: `${where(r)}: ${conv.error}` });
          continue;
        }
        if (canonicalizeCellValue(getField(appRec, key) ?? '') === canonicalizeCellValue(conv.value)) continue;
        applyFieldToMarker(updated, key, conv, nowIso);
        appChanged = true;
        pulledKeys.add(key);
        plan.summary.toApp += 1;
      }
      for (const key of errorKeys) {
        if (!appChangedSet.has(key)) {
          next.problems.push({ markerId, scopeId: scope.scopeId, message: `${where(r)}: "${scope.columns.find((c) => c.key === key)?.header || key}" shows ${row[colOfKey.get(key)].error}, so it was skipped` });
        }
      }
      if (appChanged) {
        updated.changedBy = sheetEditor;
        updated.changedDate = nowIso;
        plan.markerWrites[markerId] = updated;
      }

      const finalRec = appChanged ? appRecordOf(updated, scope, layout) : appRec;
      const finalFps = fieldPrintsOf(finalRec);
      if (storedBase) {
        for (const key of pulledKeys) {
          const before = getFp(storedBase, key);
          const pulled = getFp(finalFps, key);
          if (before !== pulled && !isLegacyPrint(before)) next.undoWatch[`${markerId}|${key}`] = { t: now.getTime(), before, pulled };
        }
      }
      if (pulledKeys.size && storedBase) {
        const pulledFields = JSON.parse(JSON.stringify(storedBase));
        for (const key of pulledKeys) setFp(pulledFields, key, getFp(finalFps, key));
        plan.pullBaseline[markerId] = { scopeId: scope.scopeId, fields: pulledFields };
      }
      const nextFields = base ? JSON.parse(JSON.stringify(base)) : {};
      for (const key of keys) {
        if (conflicts.has(key) || bad.has(key)) continue;
        // A formula showing an error, unchanged in the app: leave the person's
        // formula and the agreed value alone.
        if (errorKeys.has(key) && !appChangedSet.has(key)) continue;
        // A blank still waiting on the file: the agreed value stays, so an app
        // change made meanwhile is written once the wait is over.
        if (waitKeys.has(key)) continue;
        setFp(nextFields, key, getFp(finalFps, key));
        const col = colOfKey.get(key);
        if (col == null) continue;
        if (heldKeys.has(key)) continue; // left blank in the sheet until an editor chooses
        if (stuckKeys.has(key)) {
          if (!waitKeys.has(key) && !isBlankCell(cellValueFor(scope, key, finalRec))) {
            next.problems.push({ markerId, scopeId: scope.scopeId, message: `${where(r)}: "${scope.columns.find((c) => c.key === key)?.header || key}" is inside merged cells, so Survey can't fill it in. Unmerge those cells to sync it.` });
          }
          continue;
        }
        const carry = carriedEdits.has(`${markerId}|${key}`) && !appChangedSet.has(key);
        const want = carry ? carriedEdits.get(`${markerId}|${key}`) : sheetWant(key, cellValueFor(scope, key, finalRec), row[col]);
        if (!cellSays(row, key, want)) {
          writeCell(r, key, want, row[col], markerId);
          if (carry) continue;
          if (!fromSheet.has(key)) {
            plan.summary.toSheet += 1;
            if (base && lateSaves && !isLegacyPrint(getFp(base, key))) next.recentWrites[`${markerId}|${key}`] = { t: now.getTime(), was: getFp(base, key), wrote: getFp(finalFps, key) };
          }
        }
      }
      // Answers the layout no longer has stay in the baseline: a device still
      // on the older template must not make them look changed on both sides.
      nextBaseline[markerId] = { scopeId: scope.scopeId, fields: nextFields };

      if (conflicts.size) {
        const fields = [...conflicts].sort();
        next.conflicts[markerId] = {
          scopeId: scope.scopeId,
          name: String(marker.name || ''),
          fields: fields.map((key) => ({
            key,
            header: scope.columns.find((c) => c.key === key)?.header || key,
            app: displayOf(getField(appRec, key)),
            sheet: displayOf(row[colOfKey.get(key)]),
            appSig: textSig(getField(appRec, key)),
            sheetSig: textSig(row[colOfKey.get(key)]),
          })),
          at: next.conflicts[markerId]?.at || nowIso,
        };
        plan.summary.conflicts += 1;
      } else {
        delete next.conflicts[markerId];
      }
    }
    if (clearedRows.length) {
      notice({ scopeId: scope.scopeId, message: `${clearedRows.length === 1 ? `Row ${clearedRows[0] + 1}` : `${clearedRows.length} rows`} in "${sheet.title}" had every cell cleared, so Survey kept ${clearedRows.length === 1 ? 'that marker\'s' : 'those markers\''} values and put them back. To remove a marker, delete its whole row.` });
    }
  }

  if (newRowsWaiting) {
    next.problems.unshift({ message: `${newRowsWaiting} more new rows from the sheet come in over the next rounds (at most ${MAX_NEW_ROWS_PER_ROUND} a round).` });
  }

  // Items deleted in the app whose row went: remembered (newest 5,000) so a
  // sheet restored from its history cannot bring them back.
  const goneIds = Object.keys(next.gone);
  if (goneIds.length > 5000) {
    goneIds.sort((a, b) => String(next.gone[a]).localeCompare(String(next.gone[b])));
    for (const id of goneIds.slice(0, goneIds.length - 5000)) delete next.gone[id];
  }
  // At most 200 problems, each short: they are saved with the link and sent
  // with every status, and a sheet can hold any amount of text.
  // Shown even when the item is gone: "deleted in Survey, so the row was
  // kept" is about a deleted item. They expire on their own.
  const shown = next.notices.map(({ t, ...p }) => p);
  next.problems = [...shown, ...next.problems].slice(0, 200).map((p) => ({ ...p, message: displayOf(p.message) }));

  // Conflicts and lists of markers that no longer exist go away.
  for (const id of Object.keys(next.conflicts)) if (!markers[id]) delete next.conflicts[id];
  for (const id of Object.keys(next.removedInSheet)) if (!markers[id]) delete next.removedInSheet[id];
  for (const id of Object.keys(next.choices)) if (!markers[id]) delete next.choices[id];
  // An item deleted in the app while its tab is locked keeps its baseline,
  // so its row is taken out once unlocked instead of coming back as new.
  const lockedScopes = new Set(next.lockedTabs);
  for (const id of Object.keys(nextBaseline)) {
    if (!markers[id] && !plan.markerWrites[id] && !next.tombstones[id] && !lockedScopes.has(nextBaseline[id]?.scopeId)) delete nextBaseline[id];
  }

  for (const flag of Object.keys(next.stuck)) if (!markers[flag.split('|')[0]]) delete next.stuck[flag];
  // A locked tab's rows weren't looked at: a held erase with blanks on it,
  // and an editor's choice about that erase, wait for the tab instead of
  // being used up or dropped. Dropped, its blanks would come in as plain
  // edits once it's unlocked if fewer than BIG_ERASE were left. A hold saved
  // before it named its tabs counts as on every tab.
  const lockedNow = new Set(next.lockedTabs);
  const waitsOnLocked = Boolean(state.heldErase) && lockedNow.size > 0
    && (heldOn === null || heldOn.some((id) => lockedNow.has(id)));
  if (waitsOnLocked && state.eraseChoice) next.eraseChoice = state.eraseChoice;
  else delete next.eraseChoice; // used once
  // Only the locked tabs of the hold keep waiting; its open tabs were done.
  const lockedPart = waitsOnLocked ? (heldOn === null ? [...lockedNow] : heldOn.filter((id) => lockedNow.has(id))) : [];
  const was = waitsOnLocked ? state.heldErase : {};
  if (held || waitsOnLocked) {
    next.heldErase = {
      count: Math.max(held, was.count || 0),
      items: Math.max(heldItems.size, was.items || 0),
      // While a choice waits, the hold it answers is only its locked part: a
      // blank held meanwhile on another tab is not answered by that choice
      // (it is held again each round, and asked about once the choice is used).
      scopes: waitsOnLocked && state.eraseChoice ? lockedPart : [...new Set([...heldScopes, ...lockedPart])],
      at: state.heldErase?.at || nowIso,
    };
  } else {
    delete next.heldErase;
  }
  plan.erasing = erasing;
  plan.erased = erased;
  return { ...plan, baseline: nextBaseline, state: next };
}
