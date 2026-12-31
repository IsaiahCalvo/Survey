/**
 * tabStrip.js — pure rules for the desktop document tab strip (Drawboard shell
 * audit, Chunk C, 2026-10-13). No React, no DOM: AppShell and TabBar call these
 * and tests/tabStrip.test.mjs pins them.
 *
 *  - which tabs a menu action closes, and which tab becomes active after;
 *  - which tabs hold work a close would lose (the same rule the reload warning
 *    uses: utils/beforeUnloadGuard.js), and the words of the one confirm;
 *  - the saved list of open tabs (per signed-in user, localStorage) and the
 *    plan that reopens it after a reload.
 */
import { cleanSizeRuns } from '../utils/pageSizeRuns.js';
import { isDeviceDocumentId } from '../services/deviceFiles.js';
import { shouldWarnBeforeUnloadForTab } from '../utils/beforeUnloadGuard.js';

export const TAB_SESSION_VERSION = 1;
const TAB_SESSION_PREFIX = 'survey.openTabs.v1:';
// A long session can hold many documents; past this the oldest are dropped.
export const TAB_SESSION_MAX_TABS = 40;

const isDocumentTab = (tab) => Boolean(tab) && !tab.isHome;

/** The ids of the tabs a menu action closes, in strip order. */
export function tabIdsForCloseAction(tabs, action, tabId) {
  const documentTabs = (Array.isArray(tabs) ? tabs : []).filter(isDocumentTab);
  if (action === 'close') return documentTabs.some((tab) => tab.id === tabId) ? [tabId] : [];
  if (action === 'closeOthers') return documentTabs.filter((tab) => tab.id !== tabId).map((tab) => tab.id);
  if (action === 'closeAll') return documentTabs.map((tab) => tab.id);
  return [];
}

/**
 * The tab that is active after `closingIds` close. The active tab stays when it
 * survives. Otherwise the next document to its right takes over (what the old
 * single close did), else the nearest one to its left, else Home.
 */
export function pickActiveTabAfterClose(tabs, closingIds, activeTabId, homeTabId) {
  const closing = new Set(closingIds || []);
  const list = Array.isArray(tabs) ? tabs : [];
  if (!closing.has(activeTabId)) return activeTabId;
  const index = list.findIndex((tab) => tab.id === activeTabId);
  for (let i = index + 1; i < list.length; i += 1) {
    if (isDocumentTab(list[i]) && !closing.has(list[i].id)) return list[i].id;
  }
  for (let i = index - 1; i >= 0; i -= 1) {
    if (isDocumentTab(list[i]) && !closing.has(list[i].id)) return list[i].id;
  }
  return homeTabId;
}

/** The tabs among `closingIds` whose close would lose work. */
export function tabsWithUnsavedWork(tabs, closingIds) {
  const closing = new Set(closingIds || []);
  return (Array.isArray(tabs) ? tabs : [])
    .filter((tab) => closing.has(tab.id) && shouldWarnBeforeUnloadForTab(tab));
}

/**
 * The confirm a close needs, or null when it can go straight through.
 * Close all always asks once (Drawboard: "Close all open documents (N)?");
 * anything else asks only when a closing tab holds work that is not saved.
 */
export function closeConfirmFor({ tabs, closingIds, action }) {
  const count = (closingIds || []).length;
  const unsaved = tabsWithUnsavedWork(tabs, closingIds);
  const askAll = action === 'closeAll' && count > 1;
  // KAL-1052: marks this device had no room to keep are only in the open tab.
  const onlyOpen = tabs.filter((tab) => closingIds?.includes(tab.id) && hasMarksOnlyInOpenTab(tab));
  if (!askAll && unsaved.length === 0 && onlyOpen.length === 0) return null;

  // #2351: a file whose marks are kept in Survey only has its PDF on this
  // computer left behind, so its words never say anything is lost.
  const lost = unsaved.filter((tab) => !keepsMarksInSurvey(tab));
  const kept = unsaved.filter(keepsMarksInSurvey);
  let message = '';
  if (lost.length === 1) {
    message = `"${lost[0].name}" has changes that are not saved. Closing loses them.`;
  } else if (lost.length > 1) {
    message = `${lost.length} documents have changes that are not saved. Closing loses them.`;
  } else if (!kept.length) {
    message = 'They stay in Documents.';
  }
  if (kept.length) {
    const keptWords = kept.length === 1
      ? `"${kept[0].name}" has marks that are not written to its PDF on this computer. They stay in Survey.`
      : `${kept.length} documents have marks that are not written to their PDFs on this computer. They stay in Survey.`;
    message = message ? `${message} ${keptWords}` : keptWords;
  }
  if (onlyOpen.length) {
    const words = `${onlyOpen.length === 1 ? `"${onlyOpen[0].name}" has` : `${onlyOpen.length} documents have`} marks this device had no room to save. Closing now loses them.`;
    message = unsaved.length ? `${words} ${message}` : words;
  }

  let title;
  if (askAll) title = `Close all open documents (${count})?`;
  else if (count === 1) title = 'Close without saving?';
  else title = `Close ${count} documents?`;

  return {
    title,
    message,
    confirmLabel: unsaved.length || onlyOpen.length ? 'Close without saving' : 'Close all',
    danger: lost.length > 0 || onlyOpen.length > 0,
    // #2351: Save writes each unsaved file first (as Ctrl+S), then closes.
    saveLabel: unsaved.length ? 'Save' : null,
    unsavedIds: unsaved.map((tab) => tab.id),
  };
}

/**
 * "Close without saving" must lose the changes, as the confirm says. A local
 * file's viewer keeps a copy of its marks in this browser on every change (so
 * a crash or reload loses nothing), and that copy brought the dropped stroke
 * back after a reload (batch-6 verify). AppShell sends this event, with the
 * tab's id, for each tab closed that way; the tab's viewer puts its local
 * copy back to the last Save (PDFViewer). Cloud documents never ask (their
 * changes are synced as they are made), so they never get it.
 */
export const DISCARD_LOCAL_DRAFT_EVENT = 'survey:discard-local-draft';

/**
 * Sent with { tabIds, finished: false } before tabs close: a viewer with a path
 * half drawn finishes it, so it is saved with the rest, and says so in
 * `finished` (AppShell then waits for that save before it closes the tab).
 */
export const FINISH_DRAFTS_EVENT = 'survey:finish-drafts';

/**
 * #2351: closing tabs or quitting the desktop app with unsaved local files,
 * the person chose Save. AppShell sends this with the tabs to save and an
 * empty `waits` list; each of those tabs' viewers pushes a promise that
 * resolves true once its file is written (the same as Ctrl+S), false when it
 * could not be.
 */
export const SAVE_LOCAL_FILES_EVENT = 'survey:save-local-files';

/**
 * #2351: a viewer says whether its document's PDF on this computer is behind
 * its marks (`{ tabId, behind }`). Only a document with an id uses it (a Ctrl+O
 * file): its marks are kept in Survey's own copy, so the only thing a close
 * leaves behind is the disk file. AppShell keeps it on the tab as
 * `localFileBehind`.
 */
export const LOCAL_FILE_BEHIND_EVENT = 'survey:local-file-behind';

/** KAL-1052: `{ tabId, onlyOpen }`, kept on the tab as `marksOnlyInOpenTab`. */
export const MARKS_ONLY_IN_TAB_EVENT = 'survey:marks-only-in-tab';
export const hasMarksOnlyInOpenTab = (tab) => tab?.marksOnlyInOpenTab === true;

/** A tab whose marks are safe in Survey and only its disk file is behind. */
export const keepsMarksInSurvey = (tab) => Boolean(tab?.file?.id);

/** The open tabs whose local file has marks that are not saved. */
export function unsavedLocalTabs(tabs) {
  return (Array.isArray(tabs) ? tabs : []).filter((tab) => shouldWarnBeforeUnloadForTab(tab));
}

/** The tabs whose local copy a confirmed close drops: the unsaved ones. */
export function tabIdsToDiscardOnClose(tabs, closingIds) {
  return tabsWithUnsavedWork(tabs, closingIds).map((tab) => tab.id);
}

/* ---------- saved open tabs ---------- */

/** A cloud document id the app can open again, or null. */
export function persistableDocumentId(tab) {
  if (!isDocumentTab(tab)) return null;
  const id = tab.file?.id ?? tab.documentId ?? null;
  if (id == null) return null;
  const text = String(id);
  // temp-… rows are uploads still in flight; they get a new id when they land.
  if (!text || text.startsWith('temp-')) return null;
  return text;
}

export function tabSessionStorageKey(userId) {
  return userId ? `${TAB_SESSION_PREFIX}${userId}` : null;
}

const VIEW_MODES = ['fitPage', 'fitWidth', 'fitHeight', 'manual'];

/**
 * Where someone was in a document, or null at the start of it: { page, mode },
 * the spot { x, y } of the page that was in the middle of the view, and with a
 * zoom of their own its `scale`. A fitted page keeps the zoom it had too, in
 * `fit`, for a window that is still the same size: in a set of mixed sheets it
 * depends on which sheet was fitted. Mixed sheets keep their sizes too
 * (utils/pageSizeRuns.js), to lay them out right at once. Takes a tab's view state or a saved place.
 */
export function savedPlace(value) {
  const spot = value?.place || value;
  const page = Math.trunc(Number(spot?.page ?? value?.pageNum));
  const scale = Number(value?.scale);
  let mode = VIEW_MODES.includes(value?.mode ?? value?.zoomMode) ? value.mode ?? value.zoomMode : 'fitPage';
  if (mode === 'manual' && !(scale > 0 && Number.isFinite(scale))) mode = 'fitPage';
  if (!(page >= 1) || (page === 1 && mode === 'fitPage')) return null;
  const at = Number.isFinite(spot.x) && Number.isFinite(spot.y) ? { x: spot.x, y: spot.y } : {};
  const fit = mode !== 'manual' && [spot.fit?.scale, spot.fit?.w, spot.fit?.h].every((n) => Number.isFinite(n) && n > 0)
    ? { fit: { scale: spot.fit.scale, w: spot.fit.w, h: spot.fit.h } } : {};
  const sizes = cleanSizeRuns(spot.sizes);
  return { page, mode, ...(mode === 'manual' ? { scale: Math.round(scale * 1e4) / 1e4 } : {}), ...at, ...fit, ...(sizes ? { sizes } : {}) };
}

/** The open tabs as the small record kept in localStorage. */
export function serializeTabSession(tabs, activeTabId) {
  const entries = [];
  const seen = new Set();
  let active = null;
  for (const tab of Array.isArray(tabs) ? tabs : []) {
    const id = persistableDocumentId(tab);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    // A tab not brought to the front yet keeps the place it was saved with.
    const at = savedPlace(tab.viewState || tab.startAt);
    entries.push({ id, name: String(tab.name || ''), ...(at ? { at } : {}) });
    if (tab.id === activeTabId) active = id;
  }
  return {
    v: TAB_SESSION_VERSION,
    tabs: entries.slice(-TAB_SESSION_MAX_TABS),
    active,
  };
}

/** Reads the saved tabs; null for nothing saved, a bad record or no storage. */
export function readTabSession(storage, userId) {
  const key = tabSessionStorageKey(userId);
  if (!key || !storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.v !== TAB_SESSION_VERSION || !Array.isArray(parsed.tabs)) return null;
    const tabs = parsed.tabs
      .filter((entry) => entry && typeof entry.id === 'string' && entry.id)
      .map((entry) => {
        const at = savedPlace(entry.at);
        return { id: entry.id, name: typeof entry.name === 'string' ? entry.name : '', ...(at ? { at } : {}) };
      });
    return { v: TAB_SESSION_VERSION, tabs, active: typeof parsed.active === 'string' ? parsed.active : null };
  } catch {
    return null;
  }
}

/** Writes the saved tabs. Returns false when storage refused (private mode, full). */
export function writeTabSession(storage, userId, session) {
  const key = tabSessionStorageKey(userId);
  if (!key || !storage) return false;
  try {
    storage.setItem(key, JSON.stringify(session));
    return true;
  } catch {
    return false;
  }
}

/** After sign-out: the saved tabs stay for the same person's next sign-in
 *  (they reopen by id), without the names of the files. */
export function forgetSavedTabNames(storage) {
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key?.startsWith(TAB_SESSION_PREFIX)) continue;
      const session = JSON.parse(storage.getItem(key));
      if (!Array.isArray(session?.tabs)) continue;
      storage.setItem(key, JSON.stringify({ ...session, tabs: session.tabs.map(({ id }) => ({ id, name: '' })) }));
    }
  } catch { /* storage off or unreadable */ }
}

/**
 * What to reopen: the saved documents that still exist in `documents` (the
 * signed-in user's library — deleted, archived and no-longer-shared documents
 * are not in it), in saved order, minus the ones already open.
 */
export function planTabRestore(session, documents, openTabs = []) {
  if (!session || !Array.isArray(session.tabs) || !session.tabs.length) {
    return { rows: [], activeDocumentId: null, skipped: [] };
  }
  const byId = new Map();
  for (const row of Array.isArray(documents) ? documents : []) {
    if (row?.id != null) byId.set(String(row.id), row);
  }
  const alreadyOpen = new Set(
    (Array.isArray(openTabs) ? openTabs : []).map(persistableDocumentId).filter(Boolean),
  );
  const rows = [];
  const skipped = [];
  for (const entry of session.tabs) {
    const row = byId.get(entry.id);
    if (!row) { skipped.push(entry.id); continue; }
    if (alreadyOpen.has(entry.id)) continue;
    alreadyOpen.add(entry.id);
    rows.push(row);
  }
  const places = Object.fromEntries(session.tabs.filter((entry) => entry.at).map((entry) => [entry.id, entry.at]));
  const activeDocumentId = session.active && rows.some((row) => String(row.id) === session.active)
    ? session.active
    : null;
  return { rows, activeDocumentId, skipped, places, order: session.tabs.map((entry) => entry.id) };
}

/**
 * The strip after a restore: every tab back in its saved place, the document a
 * link opened first too (it used to jump to the front of the strip). One the
 * saved strip does not know goes last, where a new tab opens.
 */
export function stripInSavedOrder(tabs, order = []) {
  const at = new Map(order.map((id, i) => [String(id), i]));
  const place = (tab) => {
    const id = persistableDocumentId(tab);
    if (tab?.isHome) return -1;
    return id != null && at.has(String(id)) ? at.get(String(id)) : order.length;
  };
  return tabs.map((tab, i) => ({ tab, i, place: place(tab) }))
    .sort((a, b) => a.place - b.place || a.i - b.i)
    .map(({ tab }) => tab);
}

/** True when the library holds at least one real (not in-flight) document. */
export function libraryHasLoaded(documents) {
  return (Array.isArray(documents) ? documents : [])
    .some((row) => row?.id != null && !String(row.id).startsWith('temp-'));
}

/** The phone viewer's More menu asks AppShell to rename the open document. */
export const RENAME_OPEN_DOCUMENT_EVENT = 'survey-rename-open-document';

/**
 * A document its tab can rename: the signed-in user's cloud one, or a file kept
 * on this device. `notMine` holds the ids Home won't let this person rename
 * (someone else's, or locked), so the tab never offers a rename that fails.
 */
export function canRenameTab(tab, signedIn, notMine = null) {
  const id = persistableDocumentId(tab);
  if (notMine?.has?.(String(id))) return false;
  return id !== null && (Boolean(signedIn) || isDeviceDocumentId(id));
}

/**
 * The restore / save rules of useTabSession, without React. One per AppShell.
 *
 * Account switch without a reload (Codex on #817): a session can expire and a
 * different person sign in while the strip still holds the first person's
 * tabs, and `documents` still holds the first person's library until the new
 * one arrives. So:
 *  - restore waits for a library that belongs to the signed-in user
 *    (`documentsUserId`, stamped where the library is loaded);
 *  - every tab belongs to the account that was signed in when it was opened,
 *    and only the signed-in user's own tabs are ever matched or written under
 *    that user's key. Another account's tab ids are never saved.
 */
export function createTabSessionController(getStorage) {
  let restoredFor = null;
  let lastWritten = null;
  // The commit that restores still holds the old strip; its write would
  // replace the saved list with it, so that one write is skipped.
  let skipWrite = false;
  let lastSignedIn = null;
  let tabOwner = new Map(); // tab id -> the user it was opened under

  const claim = (list, userId) => {
    const next = new Map();
    for (const tab of list) if (tab?.id != null) next.set(tab.id, tabOwner.get(tab.id) ?? userId);
    tabOwner = next;
  };
  const noteUser = (userId, tabs) => {
    const list = Array.isArray(tabs) ? tabs : [];
    // Tabs opened before a switch (or while signed out after it) stay with the
    // account that was signed in before.
    if (userId && lastSignedIn && userId !== lastSignedIn) claim(list, lastSignedIn);
    if (userId) {
      lastSignedIn = userId;
      claim(list, userId);
    }
  };
  const ownTabs = (tabs, userId) => (Array.isArray(tabs) ? tabs : [])
    .filter((tab) => tabOwner.get(tab?.id) === userId);

  return {
    /** Reopens the saved tabs once per signed-in user; returns the plan or null. */
    restore({ enabled = true, userId, documents, documentsUserId, tabs, onRestore }) {
      noteUser(userId, tabs);
      if (!userId || restoredFor === userId) return null;
      if (!enabled) {
        // Phone shell booted on Home: once this user's library has loaded,
        // mark the session settled so leaving phone device mode later does not
        // suddenly reopen a stale drawing over the Projects list (#1738).
        if (documentsUserId === userId) restoredFor = userId;
        return null;
      }
      // The stamp proves this user's library load finished, even when it
      // returned no documents (Codex, #817: an empty library must still
      // restore - skipping everything - so the stale session is cleared).
      if (documentsUserId !== userId) return null;
      restoredFor = userId;
      lastWritten = null;
      skipWrite = false;
      const plan = planTabRestore(readTabSession(getStorage(), userId), documents, ownTabs(tabs, userId));
      if (plan.skipped.length) {
        console.info('[TabSession] skipped documents that are no longer available:', plan.skipped.length);
      }
      if (plan.rows.length) {
        skipWrite = true;
        try {
          onRestore?.(plan);
        } catch (error) {
          console.warn('[TabSession] restore failed', error);
        }
      }
      return plan;
    },
    /** Saves the signed-in user's own tabs; true when something was written. */
    save({ enabled = true, userId, tabs, activeTabId }) {
      noteUser(userId, tabs);
      if (!enabled || !userId || restoredFor !== userId) return false;
      if (skipWrite) { skipWrite = false; return false; }
      const session = serializeTabSession(ownTabs(tabs, userId), activeTabId);
      const text = JSON.stringify(session);
      if (text === lastWritten) return false;
      if (!writeTabSession(getStorage(), userId, session)) return false;
      lastWritten = text;
      return true;
    },
  };
}
