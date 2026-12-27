// Page names and bookmarks everyone on a document sees.
//
// They live in the document's shared store (the live-editing meta map), one
// entry each, so two people adding bookmarks at the same time both keep
// theirs. A page is stored by its sheet's key (sheetKeys in
// utils/pageRecordsMarkSheets.js) with its number as the fallback, so a name
// or a bookmark follows its sheet when pages move and comes back when a
// deleted page does. null = deleted.
//
// Until somebody names a page or makes a bookmark there is nothing shared:
// each window shows the PDF's own outline, read from the file. The outline
// joins the shared list once (`sidebarShared` is 2 from then on; 1 = a window
// shared its bookmarks before it had read the outline).
export const SIDEBAR_SHARED_KEY = 'sidebarShared';
export const OUTLINE_IN = 2;
const BOOKMARK = 'bookmark:';
const PAGE_NAME = 'pageName:';

export const isSidebarMetaKey = (key) => key === SIDEBAR_SHARED_KEY || key.startsWith(BOOKMARK) || key.startsWith(PAGE_NAME);

const baseOf = (key) => String(key || '').split('|', 1)[0];
const pageKeyFor = (keys, page) => keys?.[page - 1] || `p:${page}`;

/** The page a stored { key, page } is on now, or null while its sheet is deleted. */
function pageOf(stored, keys) {
  const { key, page } = stored || {};
  if (keys?.length && key && baseOf(key) === baseOf(keys[0])) {
    const index = keys.indexOf(key);
    return index < 0 ? null : index + 1;
  }
  return Number(page) || null;
}

// The number is for a window that has other bytes open, so it is kept current (0 = deleted).
const refreshed = (stored, keys) => (stored || []).map((one) => ({ ...one, page: pageOf(one, keys) || 0 }));
const storedPages = (bookmark, keys) => (bookmark.pageIds || []).map((page) => ({ key: pageKeyFor(keys, page), page }));

const plain = (bookmark) => ({
  id: bookmark.id,
  name: bookmark.name,
  type: bookmark.type === 'folder' ? 'folder' : 'bookmark',
  parentId: bookmark.parentId || null,
  order: Number.isFinite(bookmark.order) ? bookmark.order : null,
  outlinePath: Array.isArray(bookmark.outlinePath) && bookmark.outlinePath.length ? bookmark.outlinePath : null,
});
const sameBookmark = (a, b) => JSON.stringify([plain(a), a.pageIds || []]) === JSON.stringify([plain(b), b.pageIds || []]);

/** Shared entries ({ meta key: value }) as the sidebar shows them, or null when nothing is shared yet. */
export function readSharedSidebar(entries, keys) {
  if (!entries?.[SIDEBAR_SHARED_KEY]) return null;
  const bookmarks = [];
  const pageNames = {};
  for (const [metaKey, value] of Object.entries(entries)) {
    if (!value) continue;
    if (metaKey.startsWith(BOOKMARK)) {
      bookmarks.push({
        ...plain({ ...value, id: metaKey.slice(BOOKMARK.length) }),
        pageIds: (value.pages || []).map((stored) => pageOf(stored, keys)).filter(Boolean),
        children: [],
        source: 'user',
        // The page is the bookmark's target, not the PDF's own destination,
        // which names the page's old number.
        manualPageOverride: true,
      });
    } else if (metaKey.startsWith(PAGE_NAME)) {
      const page = pageOf({ key: metaKey.slice(PAGE_NAME.length), page: value.page }, keys);
      if (page && value.name) pageNames[page] = value.name;
    }
  }
  bookmarks.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || (a.id < b.id ? -1 : 1));
  return { bookmarks, pageNames };
}

/** What to store so that the shared entries say what `state` shows: { meta key: value }. */
export function sidebarWrites(state, entries, keys, outlineIn = false) {
  const writes = {};
  const shared = readSharedSidebar(entries, keys);
  const mark = outlineIn ? OUTLINE_IN : (entries?.[SIDEBAR_SHARED_KEY] || 1);
  if (entries?.[SIDEBAR_SHARED_KEY] !== mark) writes[SIDEBAR_SHARED_KEY] = mark;
  const before = new Map((shared?.bookmarks || []).map((bookmark) => [bookmark.id, bookmark]));
  for (const [index, bookmark] of (state.bookmarks || []).entries()) {
    if (!bookmark?.id || bookmark.onlyHere) continue;
    const was = before.get(bookmark.id);
    before.delete(bookmark.id);
    const old = entries?.[BOOKMARK + bookmark.id]?.pages || [];
    const now = refreshed(old, keys);
    if (was && sameBookmark(was, bookmark) && JSON.stringify(old) === JSON.stringify(now)) continue;
    const { id, ...value } = plain(bookmark);
    // The panel reads no order as 0, in list order: say that in numbers.
    value.order ??= index * 1e-6;
    // Still the same pages: keep a deleted one, for when it comes back.
    const samePages = was && JSON.stringify(was.pageIds) === JSON.stringify(bookmark.pageIds || []);
    writes[BOOKMARK + id] = { ...value, pages: samePages ? now : storedPages(bookmark, keys) };
  }
  for (const id of before.keys()) writes[BOOKMARK + id] = null;
  const names = state.pageNames || {};
  const namesBefore = shared?.pageNames || {};
  for (const page of new Set([...Object.keys(names), ...Object.keys(namesBefore)])) {
    if ((names[page] || '') === (namesBefore[page] || '')) continue;
    // One entry per page: an older one under another key goes.
    for (const [metaKey, value] of Object.entries(entries || {})) {
      if (value && metaKey.startsWith(PAGE_NAME) && pageOf({ key: metaKey.slice(PAGE_NAME.length), page: value.page }, keys) === Number(page)) writes[metaKey] = null;
    }
    if (names[page]) writes[PAGE_NAME + pageKeyFor(keys, Number(page))] = { name: names[page], page: Number(page) };
  }
  for (const [metaKey, value] of Object.entries(entries || {})) {
    if (!value || !metaKey.startsWith(PAGE_NAME) || metaKey in writes) continue;
    const page = pageOf({ key: metaKey.slice(PAGE_NAME.length), page: value.page }, keys) || 0;
    if (page !== value.page) writes[metaKey] = { ...value, page };
  }
  return writes;
}

const fromOutline = (bookmark) => (Array.isArray(bookmark.outlinePath) && bookmark.outlinePath.length > 0)
  || (typeof bookmark.sourceId === 'string' && bookmark.sourceId.startsWith('pdfjs:'));
const likeness = (bookmark) => JSON.stringify([bookmark.type === 'folder', bookmark.name, bookmark.type === 'folder' ? null : bookmark.pageIds || []]);

/** True when this browser holds a page name or a bookmark the person made. */
export const holdsOwnSidebar = (state) => Object.values(state.pageNames || {}).some(Boolean)
  || (state.bookmarks || []).some((bookmark) => !fromOutline(bookmark));

/**
 * What this browser already held, added to what is shared: its own names for
 * unnamed pages and its own bookmarks nobody shared yet (`deletedIds` were
 * shared once and deleted since).
 */
export function bringOver(shared, held, deletedIds = new Set()) {
  const ids = new Set(shared.bookmarks.map(({ id }) => id));
  const looks = new Map(shared.bookmarks.map((bookmark) => [likeness(bookmark), bookmark.id]));
  const own = (held.bookmarks || []).filter((bookmark) => bookmark?.id && !fromOutline(bookmark)
    && !ids.has(bookmark.id) && !deletedIds.has(bookmark.id));
  const same = new Map(own.filter((bookmark) => looks.has(likeness(bookmark))).map((bookmark) => [bookmark.id, looks.get(likeness(bookmark))]));
  const added = own.filter((bookmark) => !same.has(bookmark.id));
  const known = new Set([...ids, ...added.map(({ id }) => id)]);
  return {
    pageNames: { ...held.pageNames, ...shared.pageNames },
    added: added.map((bookmark) => {
      const parentId = same.get(bookmark.parentId) || bookmark.parentId || null;
      return { ...bookmark, parentId: known.has(parentId) ? parentId : null };
    }),
  };
}

/**
 * What this browser shows, put together with the shared list: { state, write }.
 * `meet`: this window has not taken the shared list in yet (the first time
 * here, or an edit made while the document was still loading). Its own list is
 * old then, so it only ever adds: written as it is, it would delete every
 * bookmark others made since. A bookmark kept `onlyHere` while its maker could
 * not edit joins the list once they can.
 */
export function joinShared(shared, held, entries, { meet = false, touched = false, canWrite = false } = {}) {
  const share = ({ onlyHere, ...bookmark }) => bookmark;
  if (meet) {
    const own = bringOver(shared, held, deletedBookmarkIds(entries));
    return canWrite
      ? { state: { pageNames: own.pageNames, bookmarks: [...shared.bookmarks, ...own.added.map(share)] }, write: true }
      : { state: { pageNames: held.pageNames, bookmarks: [...shared.bookmarks, ...own.added.map((bookmark) => ({ ...bookmark, onlyHere: true }))] }, write: false };
  }
  const mine = canWrite ? (held.bookmarks || []).filter((bookmark) => bookmark.onlyHere) : [];
  if (!mine.length) return { state: held, write: canWrite && touched };
  if (touched) return { state: { ...held, bookmarks: held.bookmarks.map(share) }, write: true };
  const ids = new Set(shared.bookmarks.map(({ id }) => id));
  return { state: { pageNames: shared.pageNames, bookmarks: [...shared.bookmarks, ...mine.filter(({ id }) => !ids.has(id)).map(share)] }, write: true };
}

/** The PDF's own bookmarks in `held` that the shared list does not have yet. */
export function outlineToAdd(shared, held) {
  const paths = new Set(shared.bookmarks.filter(({ outlinePath }) => outlinePath).map(({ outlinePath }) => outlinePath.join('>')));
  const ids = new Set(shared.bookmarks.map(({ id }) => id));
  return (held.bookmarks || []).filter((bookmark) => bookmark?.id && fromOutline(bookmark)
    && !ids.has(bookmark.id) && !paths.has((bookmark.outlinePath || []).join('>')));
}

/** Ids deleted from the shared list. */
export const deletedBookmarkIds = (entries) => new Set(Object.entries(entries || {})
  .filter(([key, value]) => key.startsWith(BOOKMARK) && !value).map(([key]) => key.slice(BOOKMARK.length)));

export const sameSidebar = (a, b) => JSON.stringify([(a.bookmarks || []).map((x) => [plain(x), x.pageIds || [], Boolean(x.onlyHere)]), Object.entries(a.pageNames || {}).filter(([, name]) => name)])
  === JSON.stringify([(b.bookmarks || []).map((x) => [plain(x), x.pageIds || [], Boolean(x.onlyHere)]), Object.entries(b.pageNames || {}).filter(([, name]) => name)]);
