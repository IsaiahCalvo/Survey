import { useCallback, useEffect, useRef, useState } from 'react';
import {
  OUTLINE_IN, SIDEBAR_SHARED_KEY, holdsOwnSidebar, isSidebarMetaKey, joinShared, outlineToAdd, readSharedSidebar, sameSidebar, sidebarWrites,
} from '../utils/sharedSidebar.js';

const heldKey = (documentId) => `pdfSidebarShared_${documentId}`;
const ownerKey = (localId) => `pdfSidebarOwner_${localId}`;
/** This browser's copy (kept by file name and size) holds another document's shared bookmarks. */
export const heldForOtherDocument = (localId, documentId) => {
  try {
    const owner = localStorage.getItem(ownerKey(localId));
    return Boolean(owner && owner !== documentId);
  } catch { return false; }
};
const readFlag = (key) => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
const setFlag = (key, value = '1') => { try { localStorage.setItem(key, value); } catch { /* private mode: it is brought over again, by id */ } };

/**
 * Keeps a document's page names and bookmarks the same in every window
 * (utils/sharedSidebar.js). The viewer's state stays what the panels draw:
 * a change the person makes (`touch()` first) is written to the shared
 * entries, and anything else that differs from them is read back.
 * `roleKnown`: until the server has said what this person may do, nothing is
 * written and nothing of theirs is given up (joinShared).
 */
export function useSharedSidebar({
  documentId, localId, outlineRead, ready, canEdit, roleKnown = true, bookmarks, pageNames, setBookmarks, setPageNames, getSheetKeys, pagesView, metaEntries, metaSetMany, metaSubscribe,
}) {
  const [tick, setTick] = useState(0);
  const touchedRef = useRef(false);
  const activeRef = useRef(false);
  const metRef = useRef(false);
  const outlineInRef = useRef(false);
  const touch = useCallback(() => { touchedRef.current = true; setTick((n) => n + 1); }, []);

  useEffect(() => { touchedRef.current = false; activeRef.current = false; metRef.current = false; outlineInRef.current = false; }, [documentId]);
  useEffect(() => {
    if (!ready || !documentId) return undefined;
    return metaSubscribe(isSidebarMetaKey, () => setTick((n) => n + 1));
  }, [ready, documentId, metaSubscribe]);

  useEffect(() => {
    if (!ready || !documentId) return;
    const flag = heldKey(documentId);
    const held = readFlag(flag);
    let state = { bookmarks, pageNames };
    if (!roleKnown && (touchedRef.current || (!held && holdsOwnSidebar(state)))) return;
    const canWrite = canEdit && roleKnown;
    const touched = touchedRef.current;
    touchedRef.current = false;
    const keys = getSheetKeys();
    let entries = metaEntries(isSidebarMetaKey);
    let shared = readSharedSidebar(entries, keys);
    if (!shared && !(canWrite && (touched || (!held && holdsOwnSidebar(state))))) return;
    let write = canWrite && (touched || !shared);
    if (shared) ({ state, write } = joinShared(shared, state, entries, { meet: !held || (touched && !metRef.current), touched, canWrite }));
    // The PDF's outline joins the list once, whoever reads it first.
    let outlineIn = outlineRead && !shared;
    if (shared && canWrite && outlineRead && entries[SIDEBAR_SHARED_KEY] !== OUTLINE_IN) {
      const listed = write ? state : shared;
      const outline = outlineToAdd(listed, { bookmarks });
      state = { ...listed, bookmarks: [...outline, ...listed.bookmarks] };
      outlineIn = true;
      write = true;
    }
    if (write) {
      const writes = sidebarWrites(state, entries, keys, outlineIn);
      if (Object.keys(writes).length && metaSetMany(writes, 'local') === false) return;
      entries = { ...entries, ...writes };
      shared = readSharedSidebar(entries, keys);
    }
    setFlag(flag);
    setFlag(ownerKey(localId), documentId);
    activeRef.current = true;
    metRef.current = roleKnown;
    outlineInRef.current = entries[SIDEBAR_SHARED_KEY] === OUTLINE_IN;
    // A viewer's own bookmarks stay in this browser, beside the shared ones.
    const next = { pageNames: shared.pageNames, bookmarks: [...shared.bookmarks, ...(canWrite ? [] : state.bookmarks.filter((bookmark) => bookmark.onlyHere))] };
    if (sameSidebar(next, { bookmarks, pageNames })) return;
    setBookmarks(next.bookmarks);
    setPageNames(next.pageNames);
  }, [ready, documentId, localId, outlineRead, canEdit, roleKnown, bookmarks, pageNames, pagesView, tick, getSheetKeys, metaEntries, metaSetMany, setBookmarks, setPageNames]);

  return { touch, activeRef, outlineInRef };
}
