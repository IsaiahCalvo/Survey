/* Data for the Home extras (homeLibrary.js): your tags, when you last opened
   each document, and which of your documents you have shared. All three are
   yours alone (migration 20261110171000_home_library.sql). A copy is kept on
   the device so the list paints with them at once, then the server's answer
   replaces it. */
import { inIdChunks } from '../utils/inIdChunks.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase as defaultClient, isSupabaseAvailable } from '../supabaseClient';
import { subscribeLibraryChange } from '../hooks/libraryChangeBus.js';
import { hasTag, readLibraryRows } from './homeLibrary.js';
import { isFeatureOn } from '../featureFlags.js';

const OPENED_EVENT = 'survey:document-opened';
const cacheKey = (userId) => `survey.home.extras.${userId}`;
// #2395: label changes made offline wait here, in order, until they reach the
// server (suite rule: every app works offline and syncs later).
const pendingKey = (userId) => `survey.home.extras.pendingTags.${userId}`;

/* A write that failed because the device is offline (not a refusal). */
export function isOfflineWriteError(error) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return /failed to fetch|fetch failed|networkerror|network request failed|load failed|internet_disconnected/i.test(String(error?.message || error || ''));
}

function readPending(userId) {
  try {
    const parsed = JSON.parse(globalThis.localStorage?.getItem(pendingKey(userId)) || '[]');
    return Array.isArray(parsed) ? parsed.filter((op) => op && (op.op === 'add' || op.op === 'remove')) : [];
  } catch {
    return [];
  }
}

function writePending(userId, ops) {
  try {
    const storage = safeStorage();
    if (!storage) return false;
    if (ops.length) storage.setItem(pendingKey(userId), JSON.stringify(ops));
    else storage.removeItem(pendingKey(userId));
    return true;
  } catch { return false; }
}

/* KAL-1044: the opens the server has not heard of yet (no signal), as
   { documentId: device time }. They were dropped, so Last opened went back to
   the old time at the next start. */
const waitingOpensKey = (userId) => `survey_home_opens_waiting_${userId}`;

function readWaitingOpens(userId) {
  try {
    const kept = JSON.parse(safeStorage()?.getItem(waitingOpensKey(userId)) || '{}');
    return new Map(Object.entries(kept && typeof kept === 'object' ? kept : {}).filter(([, at]) => Number(at) > 0));
  } catch { return new Map(); }
}

function setWaitingOpen(userId, documentId, at) {
  if (!userId) return;
  const kept = readWaitingOpens(userId);
  if (at) kept.set(documentId, at); else if (!kept.delete(documentId)) return;
  try {
    if (kept.size) safeStorage()?.setItem(waitingOpensKey(userId), JSON.stringify(Object.fromEntries(kept)));
    else safeStorage()?.removeItem(waitingOpensKey(userId));
  } catch { /* full or private */ }
}

function withWaitingOpens(opened, userId) {
  const out = new Map(opened);
  for (const [id, at] of readWaitingOpens(userId)) if ((out.get(id) || 0) < at) out.set(id, at);
  return out;
}

/** Send the opens made with no signal, oldest first, each with its own time. */
export async function flushWaitingOpens(client, userId) {
  if (!userId) return;
  for (const [documentId, at] of [...readWaitingOpens(userId)].sort((a, b) => a[1] - b[1])) {
    let error;
    try {
      ({ error } = await client.rpc('mark_document_opened_at', { p_document_id: documentId, p_opened_at: new Date(at).toISOString() }));
      // A server that does not know the call yet stamps its own time.
      if (error?.code === 'PGRST202') ({ error } = await client.rpc('mark_document_opened', { p_document_id: documentId }));
    } catch (err) { error = err; }
    if (error && isOfflineWriteError(error)) return;
    if (readWaitingOpens(userId).get(documentId) === at) setWaitingOpen(userId, documentId, null);
  }
}

/* The waiting label changes laid over a tag map, in the order they were made. */
export function applyPendingTagOps(tags, ops) {
  if (!ops?.length) return tags;
  const map = new Map(tags);
  for (const op of ops) {
    if (op.op === 'add') {
      for (const row of op.rows || []) {
        const list = [...(map.get(row.document_id) || [])];
        if (!hasTag(list, row.tag)) list.push(row.tag);
        map.set(row.document_id, list);
      }
    } else {
      const keys = new Set((op.tags || []).map((t) => String(t).toLowerCase()));
      for (const id of op.docIds || []) {
        const left = (map.get(id) || []).filter((t) => !keys.has(t.toLowerCase()));
        if (left.length) map.set(id, left); else map.delete(id);
      }
    }
  }
  return map;
}

function safeStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

function readCache(userId) {
  try {
    const parsed = JSON.parse(safeStorage()?.getItem(cacheKey(userId)) || 'null');
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      tagsKnown: true,
      tags: new Map(Object.entries(parsed.tags || {})),
      opened: withWaitingOpens(new Map(Object.entries(parsed.opened || {}).map(([id, ms]) => [id, Number(ms) || 0])), userId),
      // #2399: null until the server has answered once (unknown, not none).
      sharedByMe: Array.isArray(parsed.sharedByMe) ? new Set(parsed.sharedByMe) : null,
    };
  } catch {
    return null;
  }
}

/* KAL-907 round 5 (S1): the labels and shared list kept on this device, for
   the rail on a page other than Documents before Documents has loaded them
   (documentsRail.js). null when nothing is kept. */
export function readCachedHomeExtras(userId) {
  return userId ? readCache(userId) : null;
}

function writeCache(userId, state) {
  try {
    safeStorage()?.setItem(cacheKey(userId), JSON.stringify({
      tags: Object.fromEntries(state.tags),
      opened: Object.fromEntries(state.opened),
      sharedByMe: state.sharedByMe ? [...state.sharedByMe] : null,
    }));
  } catch { /* full or private */ }
}

// sharedByMe stays null until my_shared_document_ids answers (#2399).
// tagsKnown: false until the labels came from the device's copy or the
// server once (#2398: the phone list waits on them so its cards don't grow).
const EMPTY = { tagsKnown: false, tags: new Map(), opened: new Map(), sharedByMe: null };

/* Opening a document stamps its Last opened on the server, by the server's
   clock. The device shows its own time at once ("Just now") only until the
   server answers; then the server's time replaces it, so a device clock set
   ahead cannot pin a document to the top. Only while home-columns is on: with
   it off nothing reads Last opened, so nothing is written. A guest, a
   signed-out session or an offline device skips the server part. */
// Two people may open the same shared plan in turn on one device.
const opensByUser = new Map();
function openTimes(userId) {
  if (!opensByUser.has(userId)) opensByUser.set(userId, { pendingOpens: new Map(), serverOpens: new Map() });
  return opensByUser.get(userId);
}

// documentId -> newest server time this page has heard. Server times only go
// forward, so an answer that comes back late (an older open, or a read that
// left before the write) never moves Last opened back.

export function recordDocumentOpened(documentId, { client = defaultClient, enabled, userId = null } = {}) {
  if (!documentId || String(documentId).startsWith('temp-')) return;
  if (!(enabled ?? isFeatureOn('home-columns'))) return;
  // A file kept only on this device (a visitor's, or device-files) has no
  // server row, and its id must never leave the device (KAL-658).
  const { pendingOpens, serverOpens } = openTimes(userId);
  const local = String(documentId).startsWith('device-');
  const at = Date.now();
  const emit = (detail) => {
    try { globalThis.dispatchEvent?.(new CustomEvent(OPENED_EVENT, { detail: { ...detail, userId } })); } catch { /* no window */ }
  };
  if (local) { emit({ documentId, at }); return; }
  if (!client?.rpc || !isSupabaseAvailable()) return;
  pendingOpens.set(documentId, at);
  emit({ documentId, at });
  Promise.resolve(client.rpc('mark_document_opened', { p_document_id: documentId }))
    .then((res) => {
      const newerPending = pendingOpens.has(documentId) && pendingOpens.get(documentId) !== at;
      if (!newerPending) pendingOpens.delete(documentId);
      if (res?.error) {
        if (!newerPending && isOfflineWriteError(res.error)) setWaitingOpen(userId, documentId, at);
        console.warn('[home] mark opened failed:', res.error.message);
        return;
      }
      setWaitingOpen(userId, documentId, null);
      const serverAt = Date.parse(res?.data || '');
      if (!serverAt || serverAt < (serverOpens.get(documentId) || 0)) return;
      serverOpens.set(documentId, serverAt);
      // A later open of the same document is still out: it will answer.
      if (!newerPending) emit({ documentId, at: serverAt, server: true });
    })
    .catch((error) => {
      if (pendingOpens.get(documentId) !== at) return;
      pendingOpens.delete(documentId);
      if (isOfflineWriteError(error)) setWaitingOpen(userId, documentId, at);
    });
}

export async function loadHomeExtras(client, { tags, opened, shared }) {
  const [tagRes, openRes, sharedRes] = await Promise.all([
    tags ? readLibraryRows(() => client.from('document_tags').select('document_id, tag')
      .order('created_at', { ascending: true }).order('document_id').order('tag')) : null,
    opened ? readLibraryRows(() => client.from('document_opens').select('document_id, opened_at').order('document_id')) : null,
    shared ? readLibraryRows(() => client.rpc('my_shared_document_ids')) : null,
  ]);
  const out = {};
  if (tagRes && !tagRes.error) {
    const map = new Map();
    for (const row of tagRes.data || []) {
      const list = map.get(row.document_id) || [];
      if (!hasTag(list, row.tag)) list.push(row.tag);
      map.set(row.document_id, list);
    }
    out.tags = map;
  }
  if (openRes && !openRes.error) {
    out.opened = new Map((openRes.data || []).map((row) => [row.document_id, Date.parse(row.opened_at) || 0]));
  }
  if (sharedRes && !sharedRes.error) {
    out.sharedByMe = new Set((sharedRes.data || []).map((row) => (typeof row === 'string' ? row : row?.my_shared_document_ids || row?.id)).filter(Boolean));
  }
  return out;
}

/* The hook DocumentsLedger uses. Each part loads only when its flag is on. */
/* Whether the Home extras can load for this person at all (signed in, with
   the cloud reachable). The loading frame (HubLoading) asks the same, so it
   draws the side bar's Documents fold exactly when the loaded page will. */
export function homeExtrasAvailable(userId, client = defaultClient) {
  return Boolean(userId && client && isSupabaseAvailable());
}

export function useHomeExtras({ userId, tags = false, opened = false, shared = false, client = defaultClient } = {}) {
  const enabled = Boolean((tags || opened || shared) && homeExtrasAvailable(userId, client));
  const scope = useMemo(() => ({
    initial: enabled ? readCache(userId) || EMPTY : EMPTY,
    edits: [], revision: 0, read: 0, tail: Promise.resolve(), flushing: null,
  }), [enabled, userId, client]);
  const current = useRef(scope);
  current.current = scope;
  const [snapshot, setSnapshot] = useState(null);
  const state = snapshot?.scope === scope ? snapshot.data : scope.initial;
  const stateRef = useRef(state);
  stateRef.current = state;

  /* Send the label changes made offline, oldest first. Stops at the first
     one that still can't reach the server; one the server refuses (a
     document you lost access to) is dropped. */
  const flushPending = useCallback(() => {
    if (!enabled || !userId) return Promise.resolve();
    if (scope.flushing) return scope.flushing;
    scope.flushing = (async () => {
      let ops = readPending(userId);
      while (ops.length && scope === current.current) {
        const op = ops[0];
        const { error } = op.op === 'add'
          ? await client.from('document_tags').upsert(op.rows.map((row) => ({ user_id: userId, ...row })), { onConflict: 'user_id,document_id,tag', ignoreDuplicates: true })
          : await inIdChunks(op.docIds, (ids) => client.from('document_tags').delete().eq('user_id', userId).in('document_id', ids).in('tag', op.tags));
        if (error && isOfflineWriteError(error)) break;
        if (error) console.warn('[home] a saved label change was refused:', error.message);
        // A new instance may already have sent this label. Never remove
        // the following change in response to an old acknowledgement.
        if (scope !== current.current) break;
        const latest = readPending(userId);
        if (!latest.length || (op.id ? op.id !== latest[0].id : JSON.stringify(op) !== JSON.stringify(latest[0]))) break;
        ops = latest.slice(1);
        if (!writePending(userId, ops)) break;
      }
    })().catch((error) => {
      console.warn('[home] could not sync labels:', error?.message);
    }).finally(() => { scope.flushing = null; });
    return scope.flushing;
  }, [client, enabled, scope, userId]);

  const commit = useCallback((next) => {
    if (current.current !== scope) return;
    stateRef.current = next;
    setSnapshot({ scope, data: next });
    if (userId) writeCache(userId, scope.edits.length ? { ...next, tags: scope.saved } : next);
  }, [scope, userId]);

  const reload = useCallback(async () => {
    if (!enabled || current.current !== scope) return;
    const request = ++scope.read;
    const revision = scope.revision;
    const writing = scope.edits.length > 0;
    try {
      // The Shared by me list loads on its own, so a slow answer never holds
      // the labels (and the cards that wait for them) back.
      const sharedLoad = shared
        ? loadHomeExtras(client, { shared: true })
          .then((got) => { if (request === scope.read && got.sharedByMe) commit({ ...stateRef.current, sharedByMe: got.sharedByMe }); })
          .catch((error) => console.warn('[home] shared list load failed:', error?.message || error))
        : null;
      if (tags) await flushPending();
      if (opened) await flushWaitingOpens(client, userId);
      if (current.current !== scope || request !== scope.read) return;
      const fresh = await loadHomeExtras(client, { tags, opened, shared: false });
      if (current.current !== scope || request !== scope.read) return;
      const cur = stateRef.current;
      // A document opened while the read was out (the server has not answered
      // yet) keeps its local time; every other time is the server's.
      let openedMap = fresh.opened || cur.opened;
      if (fresh.opened) {
        const { pendingOpens, serverOpens } = openTimes(userId);
        openedMap = new Map(fresh.opened);
        for (const [id, ms] of serverOpens) if ((openedMap.get(id) || 0) < ms) openedMap.set(id, ms);
        for (const [id, ms] of pendingOpens) if ((openedMap.get(id) || 0) < ms) openedMap.set(id, ms);
        openedMap = withWaitingOpens(openedMap, userId);
      }
      // While a tag write is out, the read may predate it: keep what is on
      // screen and read again once the writes are done.
      // Label changes still waiting to be sent stay on top of the server's.
      let nextTags = fresh.tags ? applyPendingTagOps(fresh.tags, readPending(userId)) : cur.tags;
      if (scope.edits.length) {
        nextTags = cur.tags;
        scope.refresh = true;
      } else if (writing || scope.revision !== revision) {
        // The last write already finished. Read the other labels again
        // rather than dropping them or replacing the latest edit.
        return reload();
      }
      commit({ tagsKnown: true, tags: nextTags, opened: openedMap, sharedByMe: cur.sharedByMe });
      await sharedLoad;
    } catch (error) {
      console.warn('[home] extras load failed:', error?.message || error);
      // Never hold the list on labels that can't load.
      if (request === scope.read && !stateRef.current.tagsKnown) commit({ ...stateRef.current, tagsKnown: true });
    }
  }, [client, commit, enabled, flushPending, opened, scope, shared, tags, userId]);

  useEffect(() => {
    if (!enabled) return undefined;
    reload();
    const off = subscribeLibraryChange(() => { reload(); });
    const onVisible = () => { if (document.visibilityState === 'visible') reload(); };
    const onOnline = () => { reload(); };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => { off(); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('online', onOnline); };
  }, [enabled, reload, userId]);

  useEffect(() => {
    if (!enabled || !opened) return undefined;
    const onOpened = (event) => {
      const { documentId, at } = event.detail || {};
      if (!documentId || event.detail.userId !== userId) return;
      const cur = stateRef.current;
      const next = new Map(cur.opened);
      next.set(documentId, at || Date.now());
      commit({ ...cur, opened: next });
    };
    window.addEventListener(OPENED_EVENT, onOpened);
    return () => window.removeEventListener(OPENED_EVENT, onOpened);
  }, [commit, enabled, opened, userId]);

  // Paint immediately but send in click order, including the transition
  // from an online write to the offline queue.
  const saveTags = useCallback((op, write, before) => {
    if (!scope.edits.length) scope.saved = before;
    scope.edits.push(op);
    scope.revision += 1;
    commit({ ...stateRef.current, tags: applyPendingTagOps(stateRef.current.tags, [op]) });
    const save = async () => {
      if (scope !== current.current) return false;
      const pending = readPending(userId);
      if (!pending.length) {
        let error;
        try { ({ error } = await write()); } catch (err) { error = err; }
        if (!error) return true;
        if (!isOfflineWriteError(error)) return false;
      }
      const id = globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random();
      const queued = writePending(userId, [...readPending(userId), { ...op, id }]);
      if (queued && pending.length) void flushPending();
      return queued ? 'queued' : false;
    };
    const result = scope.tail.then(save);
    scope.tail = result.then(() => {});
    return result.then(async (ok) => {
      scope.edits.shift();
      if (ok) scope.saved = applyPendingTagOps(scope.saved, [op]);
      else scope.refresh = true;
      commit({ ...stateRef.current, tags: applyPendingTagOps(scope.saved, scope.edits) });
      if (!scope.edits.length && scope.refresh) {
        scope.refresh = false;
        await reload();
      }
      return ok;
    });
  }, [commit, flushPending, reload, scope, userId]);

  /* Add tags to one or many documents. Shown at once; a refused write (a
     document you lost access to) is taken back and reported. */
  const addTags = useCallback(async (docIds, newTags) => {
    if (current.current !== scope) return false;
    if (!enabled || !docIds?.length || !newTags?.length) return true;
    const cur = stateRef.current;
    const map = new Map(cur.tags);
    const rows = [];
    for (const id of docIds) {
      const list = [...(map.get(id) || [])];
      for (const tag of newTags) {
        if (hasTag(list, tag)) continue;
        list.push(tag);
        rows.push({ user_id: userId, document_id: id, tag });
      }
      map.set(id, list);
    }
    if (!rows.length) return true;
    const op = { op: 'add', rows: rows.map(({ document_id, tag }) => ({ document_id, tag })) };
    return saveTags(op, () => client.from('document_tags').upsert(rows, {
      onConflict: 'user_id,document_id,tag', ignoreDuplicates: true,
    }), cur.tags);
  }, [client, enabled, saveTags, scope, userId]);

  const removeTag = useCallback(async (docIds, tag) => {
    if (current.current !== scope) return false;
    if (!enabled || !docIds?.length || !tag) return true;
    const cur = stateRef.current;
    const key = tag.toLowerCase();
    const exact = new Set();
    for (const id of docIds) {
      const list = cur.tags.get(id) || [];
      for (const t of list) if (t.toLowerCase() === key) exact.add(t);
    }
    const removeOp = { op: 'remove', docIds: [...docIds], tags: [...exact].length ? [...exact] : [tag] };
    return saveTags(removeOp, () => inIdChunks(docIds, (ids) => client.from('document_tags').delete()
      .eq('user_id', userId).in('document_id', ids).in('tag', removeOp.tags)), cur.tags);
  }, [client, enabled, saveTags, scope, userId]);

  return { enabled, tagsKnown: Boolean(state.tagsKnown), tagsByDoc: state.tags, openedByDoc: state.opened, sharedByMeIds: state.sharedByMe, addTags, removeTag, reload };
}
