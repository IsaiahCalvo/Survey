/* Home list extras copied from Drawboard PDF's Home (trial 2026-11-09,
   /mnt/project-files/drawboard-trial/pdf-pro/r2-a-home-integrations-share.md):
   personal tags, Shared by me / Shared with me, Last opened and Created
   columns, more sorts and four list sizes. Pure helpers only, so they test
   in node (tests/homeLibrary.test.mjs); the data lives in homeLibraryData.js
   and the screens in HomeLibraryBits.jsx. Each part has its own Nightly flag:
   home-tags, home-shared-views, home-columns. */

import { searchKey } from '../utils/searchText.js';
import { dateWords, daysApart } from '../utils/dateWords.js';

/** A file's size, the same words in Documents and in Archive (#2607). */
export const formatSize = (bytes) => {
  const n = Number(bytes) || 0;
  if (n >= 1e9) return (n / 1e9).toFixed(2) + ' GB';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + ' MB';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + ' KB';
  return n + ' B';
};

export const TAG_MAX_LENGTH = 40;

/* Drawboard's tag field: "Separate tags with commas". Spaces round each tag
   go; empty pieces and repeats (any case) go; a tag longer than 40 letters
   is cut. Case is kept as typed, like Drawboard. */
export function parseTagInput(text) {
  const out = [];
  const seen = new Set();
  for (const piece of String(text || '').split(',')) {
    const tag = piece.replace(/\s+/g, ' ').trim().slice(0, TAG_MAX_LENGTH).trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

/* What the label field holds while typing: a label stops at 40 letters there
   and then, so none is cut after it was added. */
export const limitTagInput = (text) => String(text || '').split(',')
  .map((piece) => {
    const start = piece.length - piece.trimStart().length;
    return piece.slice(0, start + TAG_MAX_LENGTH);
  }).join(',');

// One collator for every compare: localeCompare with options sorts the same way
// but took 7 ms of each key typed in the search over 300 files.
const byName = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }).compare;

/* The Tags list in the side bar: each tag once with how many of the listed
   documents carry it, a to z. `tagsByDoc` is Map(docId -> string[]). */
export function tagCounts(tagsByDoc, docIds) {
  const counts = new Map();
  const names = new Map();
  for (const id of docIds || []) {
    for (const tag of tagsByDoc?.get(id) || []) {
      const key = tag.toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
      if (!names.has(key)) names.set(key, tag);
    }
  }
  return [...counts.keys()]
    .map((key) => ({ tag: names.get(key), count: counts.get(key) }))
    .sort((a, b) => byName(a.tag, b.tag));
}

/* Every tag you have used, a to z: the toggle chips in the Add tag popover. */
export function allTags(tagsByDoc) {
  return tagCounts(tagsByDoc, tagsByDoc ? [...tagsByDoc.keys()] : []).map((row) => row.tag);
}

export function hasTag(tags, tag) {
  const key = String(tag || '').toLowerCase();
  return (tags || []).some((t) => t.toLowerCase() === key);
}

/* Which documents a Home view shows.
   all            every document in the list
   shared-by-me   mine, and someone else can reach it (my_shared_document_ids)
   shared-with-me someone else's, shared with me
   A tag filter (Drawboard's Tags list) narrows any view. */
export const HOME_VIEWS = ['all', 'shared-by-me', 'shared-with-me'];

export function isSharedWithMe(raw, userId) {
  return Boolean(userId && raw?.user_id && raw.user_id !== userId);
}

export function inHomeView(raw, { view = 'all', userId = null, sharedByMeIds = null } = {}) {
  if (view === 'shared-with-me') return isSharedWithMe(raw, userId);
  if (view === 'shared-by-me') {
    return Boolean(raw?.id && userId && raw.user_id === userId && sharedByMeIds?.has(raw.id));
  }
  return true;
}

export function homeViewCounts(raws, { userId = null, sharedByMeIds = null } = {}) {
  // #2399: Shared by me is null (not 0) until the shared list has loaded.
  const counts = { all: 0, 'shared-by-me': sharedByMeIds ? 0 : null, 'shared-with-me': 0 };
  for (const raw of raws || []) {
    counts.all += 1;
    if (sharedByMeIds && inHomeView(raw, { view: 'shared-by-me', userId, sharedByMeIds })) counts['shared-by-me'] += 1;
    if (inHomeView(raw, { view: 'shared-with-me', userId })) counts['shared-with-me'] += 1;
  }
  return counts;
}

/* Search matches the name, or (with tags on) any of the document's tags,
   like Drawboard's "Keyword and tag search". */
export function matchesHomeSearch(name, tags, query) {
  const q = searchKey(query).trim();
  if (!q) return true;
  if (searchKey(name).includes(q)) return true;
  return (tags || []).some((tag) => searchKey(tag).includes(q));
}

/* Sorts. Drawboard has Name, Location, Author, Last opened, Created, Last
   modified, Last modified by me and Page count; Survey keeps its Project
   and Size and leaves Author out (a shared document's owner name is not in
   the list). A key's
   first click goes newest / biggest first for dates and numbers, a to z for
   words (Drawboard's arrows do the same). Never-opened documents sit after
   every opened one in either direction. */
export const HOME_SORTS = [
  ['name', 'File'],
  ['project', 'Project'],
  ['opened', 'Last opened'],
  ['created', 'Created'],
  ['edited', 'Last edited'],
  ['pages', 'Pages'],
  ['size', 'Size'],
];
const FIRST_DESC = new Set(['opened', 'created', 'edited', 'pages', 'size']);
export const firstSortDir = (key) => (FIRST_DESC.has(key) ? 'desc' : 'asc');

export function sortHomeRows(rows, key, dir) {
  const sign = dir === 'asc' ? 1 : -1;
  const list = [...(rows || [])];
  const num = (field) => (a, b) => {
    const x = a[field] || 0;
    const y = b[field] || 0;
    if (!x && !y) return byName(a.name || '', b.name || '');
    if (!x) return 1;
    if (!y) return -1;
    return sign * (x - y) || byName(a.name || '', b.name || '');
  };
  const word = (field) => (a, b) => sign * byName(String(a[field] || ''), String(b[field] || ''));
  const compare = {
    name: word('name'),
    project: word('project'),
    opened: num('openedMs'),
    created: num('createdMs'),
    edited: num('editedMs'),
    pages: num('pages'),
    size: num('sizeBytes'),
  }[key];
  return compare ? list.sort(compare) : list;
}

/* "3 mins ago" (Drawboard's Last opened). Under a minute: "Just now"; then
   minutes, hours, "Yesterday", days up to a week, weeks up to a month and
   months up to a year, as Drawboard's phone Dashboard reads ("3 weeks ago",
   "1 month ago"; KAL-963), then the date. */
export function relativeTime(ms, now = Date.now()) {
  const t = Number(ms) || 0;
  if (!t) return '';
  const diff = Math.max(0, now - t);
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min${min === 1 ? '' : 's'} ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = daysApart(t, now);
  if (days <= 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 30) {
    const weeks = Math.floor(days / 7);
    return `${weeks} week${weeks === 1 ? '' : 's'} ago`;
  }
  if (days < 365) {
    const months = Math.max(1, Math.floor(days / 30.44));
    return `${months} month${months === 1 ? '' : 's'} ago`;
  }
  return dateWords(new Date(t), undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/* List sizes (Drawboard's view menu: Large list, Medium list, Compact list,
   Tiles). Medium is Survey's list as it always was. */
export const LIST_DENSITIES = [
  ['large', 'Large list'],
  ['medium', 'Medium list'],
  ['compact', 'Compact list'],
  ['tiles', 'Tiles'],
];
export const DENSITY_ROW = {
  large: { thumb: 46, pad: 18, height: 76 },
  medium: { thumb: 30, pad: 12, height: 50 },
  compact: { thumb: 18, pad: 6, height: 32 },
};

/* The list's columns for the room it has. With the extras on, Survey's
   fixed class templates give way to this: columns drop one at a time as the
   list narrows (Size, Project, Last edited, Tags), so the name keeps at least
   160 px and the row's More button stays on screen. Size goes sooner, while
   the name has under 220 px (most plan names in full). Project says "On this
   device" and Tags hold the labels, so those two stay as long as they fit. Created is off until it is
   ticked in Filter > Columns, so it goes last: a column just asked for that
   never showed read as a dead tick. */
const COLUMN_WIDTH = { project: 120, opened: 108, created: 104, edited: 110, size: 72, tags: 156 };
const DROP_ORDER = ['size', 'project', 'edited', 'tags', 'opened', 'created'];
// Check, More, and the row's 2 px left edge (the selected bar). The
// thumbnail column is thumb + 24 px, as in the template below; counting
// only the thumb left the grid 24 px wider than the list, so More hid
// under the preview pane at 1440 px.
const FIXED = 32 + 36 + 2;
// The name can be 160 px at the least; Size only shows once the name has 220.
const NAME_MIN = 160;
const NAME_ROOM = 220;
// On a wide list the name has far more than it needs while the Project beside
// it was cut at 120 px: past this, each gets half of what is left, until the
// longest usual project name fits.
const NAME_PLENTY = 420;
const PROJECT_MOST = 360;

export function homeLedgerColumns({ width = 0, opened = false, created = false, tags = false, thumb = 54, show = null } = {}) {
  // KAL-907 round 4: `show` is the Filter popover's Columns choice (a Set of
  // column keys, homeColumnKeys); null shows every column the flags allow.
  const on = (key) => !show || show.has(key);
  const keys = [];
  if (on('project')) keys.push('project');
  if (opened && on('opened')) keys.push('opened');
  if (created && on('created')) keys.push('created');
  if (on('edited')) keys.push('edited');
  if (on('size')) keys.push('size');
  if (tags && on('tags')) keys.push('tags');
  const shown = new Set(keys);
  const need = (name) => FIXED + thumb + 24 + name + [...shown].reduce((sum, key) => sum + COLUMN_WIDTH[key], 0);
  if (width > 0) {
    for (const key of DROP_ORDER) {
      if (need(key === 'size' ? NAME_ROOM : NAME_MIN) <= width) continue;
      shown.delete(key);
    }
  }
  const visible = keys.filter((key) => shown.has(key));
  // A list too narrow for even the name (a third of an iPad's screen) gives the
  // name what is left, so each row's menu button stays on the list.
  const nameMin = width > 0 ? Math.min(NAME_MIN, Math.max(60, Math.floor(width - 32 - (thumb + 24) - 36))) : NAME_MIN;
  const spare = width > 0 ? Math.max(0, Math.floor((width - need(NAME_PLENTY)) / 2)) : 0;
  const wide = (key) => (key === 'project' ? Math.min(PROJECT_MOST, COLUMN_WIDTH.project + spare) : COLUMN_WIDTH[key]);
  const template = ['32px', `${thumb + 24}px`, `minmax(${nameMin}px, 2fr)`, ...visible.map((key) => `${wide(key)}px`), '36px'].join(' ');
  return { keys: visible, template };
}

/* The width a ResizeObserver reports as contentRect.width (the content box:
   no border, padding or scrollbar), read at once (KAL-907). */
export function contentBoxWidth(el) {
  if (!el) return 0;
  const style = globalThis.getComputedStyle?.(el);
  const px = (name) => parseFloat(style?.[name]) || 0;
  const width = el.getBoundingClientRect().width
    - px('borderLeftWidth') - px('borderRightWidth')
    - px('paddingLeft') - px('paddingRight')
    - Math.max(0, el.offsetWidth - el.clientWidth - px('borderLeftWidth') - px('borderRightWidth'));
  return Math.max(0, width);
}

export const HOME_VIEW_KEY = 'survey.home.listView';

export function readListView(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem(HOME_VIEW_KEY) || 'null');
    const density = LIST_DENSITIES.some(([key]) => key === parsed?.density) ? parsed.density : 'medium';
    return { density };
  } catch {
    return { density: 'medium' };
  }
}

export function writeListView(storage, view) {
  try { storage?.setItem(HOME_VIEW_KEY, JSON.stringify({ density: view.density })); } catch { /* private mode */ }
}

/* #2611: the order the person picked for the file list, kept on this device
   like the list size. The same key and words in Walkthru and Plot. `keys`
   are the sorts this list has now: a saved one that is gone (its flag is
   off) reads as Last edited, newest first. */
export const HOME_SORT_KEY = 'kalvoe.home.sort';

export function readHomeSort(storage, keys = HOME_SORTS.map(([key]) => key)) {
  try {
    const parsed = JSON.parse(storage?.getItem(HOME_SORT_KEY) || 'null');
    if (keys.includes(parsed?.key) && (parsed.dir === 'asc' || parsed.dir === 'desc')) {
      return { key: parsed.key, dir: parsed.dir };
    }
  } catch { /* private mode, or not our JSON */ }
  return { key: 'edited', dir: 'desc' };
}

export function writeHomeSort(storage, { key, dir }) {
  try { storage?.setItem(HOME_SORT_KEY, JSON.stringify({ key, dir })); } catch { /* private mode */ }
}

/* KAL-907 round 3 (Dec 16): the rail's Documents fold. All files, Shared by
   me, Shared with me and the Labels group fold under the Documents row,
   folded by default, remembered per device. It opens by itself when a shared
   view or a label is picked, so the picked row is never folded away (that
   opening is not remembered: only the chevron writes the key). Walkthru and
   Plot use the same key and rule. */
export const DOCS_NAV_OPEN_KEY = 'kalvoe.home.docsNavOpen';

export function readDocsNavOpen(storage) {
  try { return storage?.getItem(DOCS_NAV_OPEN_KEY) === '1'; } catch { return false; }
}

export function writeDocsNavOpen(storage, open) {
  try { storage?.setItem(DOCS_NAV_OPEN_KEY, open ? '1' : '0'); } catch { /* private mode */ }
}

/* Something under Documents is picked: a shared view or a label. */
export function docsNavHasActive({ view = 'all', tag = null } = {}) {
  return Boolean(tag) || (view != null && view !== 'all');
}

/* The fold's next state: it opens when something under it becomes picked,
   and otherwise stays as the person left it. */
export function nextDocsNavOpen({ open, wasActive = false, active = false }) {
  if (active && !wasActive) return true;
  return Boolean(open);
}

/* Where the All files count shows: on the Documents row while folded, on
   All files (and only there) while open. */
export function docsNavCountPlacement(open) {
  return open ? 'all-files' : 'documents';
}

/* KAL-907 6(b): the preview pane beside the list. The card splits 2.2 : 1
   (the pane is a third of 3.2 parts). The pane needs 190 px: 18 px padding
   each side round its footer (Open file 66 + Share 28 + Download 28 + two
   8 px gaps) with room for the dates; the list needs its fixed columns and a
   160 px name (check 32, thumbnail 54, More 36, 2 px edge). Below that the
   pane hides and the list takes the card (hub.css @container docs-body). */
export const PREVIEW_PANE_MIN = 190;
export const LEDGER_LIST_MIN = 32 + 54 + NAME_MIN + 36 + 2;
const PREVIEW_PARTS = 3.2;
/* The card's content width under which the pane hides: 608 px. */
export const PREVIEW_HIDE_BELOW = Math.ceil(Math.max(
  PREVIEW_PANE_MIN * PREVIEW_PARTS,
  (LEDGER_LIST_MIN * PREVIEW_PARTS) / (PREVIEW_PARTS - 1),
));

export function previewPaneFits(cardWidth) {
  const w = Number(cardWidth);
  if (!(w > 0)) return true;
  return w >= PREVIEW_HIDE_BELOW;
}

/* KAL-907 round 4 (Dec 16): the Filter button between the file count and
   Select, the same in Survey, Walkthru and Plot. Its popover narrows the
   list (Show, Project, Labels, Edited; Survey's Review status and Sheet
   details where their flags are on) and picks the list's columns. */

/* Columns, in the order the popover lists them. `key` is what the device
   keeps in kalvoe.home.columns (the same words in all three apps); `col` is
   the ledger's own column key (Labels is 'tags' in Survey's code). File is
   always on. Sheet and Status are Survey's (sheet-register and
   document-review): its sheet number line and review line under the name. */
export const HOME_COLUMNS_KEY = 'kalvoe.home.columns';
export const HOME_COLUMN_OPTIONS = Object.freeze([
  Object.freeze({ key: 'file', label: 'File', always: true }),
  Object.freeze({ key: 'sheet', label: 'Sheet', hint: 'The sheet number from the title block', only: 'sheet' }),
  Object.freeze({ key: 'status', label: 'Status', hint: 'Review status', only: 'status' }),
  Object.freeze({ key: 'project', label: 'Project', col: 'project' }),
  Object.freeze({ key: 'created', label: 'Created', hint: 'When the file was added', col: 'created' }),
  Object.freeze({ key: 'opened', label: 'Last opened', hint: 'When you last opened it', col: 'opened' }),
  Object.freeze({ key: 'edited', label: 'Last edited', col: 'edited' }),
  Object.freeze({ key: 'size', label: 'Size', col: 'size' }),
  Object.freeze({ key: 'labels', label: 'Labels', col: 'tags' }),
]);
/* The same default in all three apps: File, Project, Last opened, Last
   edited, Size, Labels (Created off). Survey's own Sheet and Status lines
   stay on until someone turns them off (they were always shown). */
export const DEFAULT_HOME_COLUMNS = Object.freeze(['file', 'project', 'opened', 'edited', 'size', 'labels']);
const SURVEY_DEFAULT_EXTRAS = Object.freeze(['sheet', 'status']);
const COLUMN_KEYS = new Set(HOME_COLUMN_OPTIONS.map((o) => o.key));

export function defaultHomeColumns() {
  return [...DEFAULT_HOME_COLUMNS, ...SURVEY_DEFAULT_EXTRAS];
}

export function readHomeColumns(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem(HOME_COLUMNS_KEY) || 'null');
    if (!Array.isArray(parsed)) return defaultHomeColumns();
    const keys = parsed.filter((k) => typeof k === 'string' && COLUMN_KEYS.has(k));
    return keys.includes('file') ? keys : ['file', ...keys];
  } catch {
    return defaultHomeColumns();
  }
}

export function writeHomeColumns(storage, keys) {
  try { storage?.setItem(HOME_COLUMNS_KEY, JSON.stringify(keys)); } catch { /* private mode */ }
}

/* Turn one column on or off. File never goes; order follows the popover. */
export function toggleHomeColumn(keys, key) {
  if (key === 'file' || !COLUMN_KEYS.has(key)) return keys;
  const set = new Set(keys);
  if (set.has(key)) set.delete(key); else set.add(key);
  set.add('file');
  return HOME_COLUMN_OPTIONS.map((o) => o.key).filter((k) => set.has(k));
}

/* The ledger's column keys (project, opened, created, edited, size, tags)
   a saved list turns on, for homeLedgerColumns({ show }). */
export function homeColumnKeys(keys) {
  const set = new Set(keys || []);
  return new Set(HOME_COLUMN_OPTIONS.filter((o) => o.col && set.has(o.key)).map((o) => o.col));
}

/* Edited: Any time / Today / Last 7 days / Last 30 days. Today starts at the
   device's midnight. */
export const EDITED_RANGES = Object.freeze([
  ['any', 'Any time'],
  ['today', 'Today'],
  ['7d', 'Last 7 days'],
  ['30d', 'Last 30 days'],
]);

export function editedSince(range, now = Date.now()) {
  if (range === 'today') {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  if (range === '7d') return now - 7 * 86400000;
  if (range === '30d') return now - 30 * 86400000;
  return 0;
}

export function passesEditedRange(editedMs, range, now = Date.now()) {
  const since = editedSince(range, now);
  if (!since) return true;
  return (Number(editedMs) || 0) >= since;
}

/* Project: no box ticked = every project. NO_PROJECT stands for files in no
   project ("Not in a project"). */
export const NO_PROJECT = '__none__';

export function projectFilterKey(projectId) {
  return projectId == null || projectId === '' ? NO_PROJECT : String(projectId);
}

export function passesProjectFilter(projectId, picked) {
  if (!picked || !picked.length) return true;
  return picked.includes(projectFilterKey(projectId));
}

/* Labels: any of the picked labels (any case). */
export function passesLabelFilter(tags, picked) {
  if (!picked || !picked.length) return true;
  const want = new Set(picked.map((t) => String(t).toLowerCase()));
  return (tags || []).some((t) => want.has(String(t).toLowerCase()));
}

export function toggleInList(list, value, { caseless = false } = {}) {
  const same = (a) => (caseless ? String(a).toLowerCase() === String(value).toLowerCase() : a === value);
  return (list || []).some(same) ? list.filter((a) => !same(a)) : [...(list || []), value];
}

/* The section explainers, word for word the same in the three apps. */
export const HOME_FILTER_TEXT = Object.freeze({
  show: 'Which files: everything, or only what is shared.',
  project: 'Only files in the projects you tick.',
  labels: 'Files with any of the labels you pick.',
  edited: 'When the file was last changed.',
  review: 'Where each drawing is in review.',
  register: 'Discipline and open items read from the sheet number and title block.',
  columns: 'What the list shows. Kept on this device.',
});

/* How many filters are on, for the button's pill. Columns are a view
   choice, not a filter, so they never count. */
export function homeFilterActiveCount({ view = 'all', projects = [], labels = [], edited = 'any', review = false, register = false } = {}) {
  let n = 0;
  if (view && view !== 'all') n += 1;
  if (projects?.length) n += 1;
  if (labels?.length) n += 1;
  if (edited && edited !== 'any') n += 1;
  if (review) n += 1;
  if (register) n += 1;
  return n;
}

// The server caps each response. Break ties with the rest of each table's
// primary key so adjacent pages cannot shuffle documents with the same date.
export async function readLibraryRows(query) {
  const data = [];
  const size = 500;
  for (;;) {
    const result = await query().range(data.length, data.length + size - 1);
    if (result.error) return result;
    const rows = result.data || [];
    data.push(...rows);
    if (rows.length < size) return { data };
  }
}
