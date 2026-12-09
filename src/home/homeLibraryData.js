/* Data for the Home extras (homeLibrary.js): your tags, when you last opened
   each document, and which of your documents you have shared. All three are
   yours alone (migration 20261110171000_home_library.sql). A copy is kept on
   the device so the list paints with them at once, then the server's answer
   replaces it. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase as defaultClient, isSupabaseAvailable } from '../supabaseClient';
import { subscribeLibraryChange } from '../hooks/libraryChangeBus.js';
import { hasTag } from './homeLibrary.js';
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
    if (ops.length) globalThis.localStorage?.setItem(pendingKey(userId), JSON.stringify(ops));
    else globalThis.localStorage?.removeItem(pendingKey(userId));
  } catch { /* full or private */ }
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
      opened: new Map(Object.entries(parsed.opened || {}).map(([id, ms]) => [id, Number(ms) || 0])),
      // #2399: null until the server has answered once (unknown, not none).
      sharedByMe: Array.isArray(parsed.sharedByMe) ? new Set(parsed.sharedByMe) : null,
    };
  } catch {
    return null;
  }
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
const pendingOpens = new Map(); // documentId -> device time, until the server answers
// documentId -> newest server time this page has heard. Server times only go
// forward, so an answer that comes back late (an older open, or a read that
// left before the write) never moves Last opened back.
const serverOpens = new Map();

export function recordDocumentOpened(documentId, { client = defaultClient, enabled } = {}) {
  if (!documentId || String(documentId).startsWith('temp-')) return;
  if (!(enabled ?? isFeatureOn('home-columns'))) return;
  // A file kept only on this device (a visitor's, or device-files) has no
  // server row, and its id must never leave the device (KAL-658).
  const local = String(documentId).startsWith('device-');
  const at = Date.now();
  const emit = (detail) => {
    try { globalThis.dispatchEvent?.(new CustomEvent(OPENED_EVENT, { detail })); } catch { /* no window */ }
  };
  if (local) { emit({ documentId, at }); return; }
  if (!client?.rpc || !isSupabaseAvailable()) return;
  pendingOpens.set(documentId, at);
  emit({ documentId, at });
  Promise.resolve(client.rpc('mark_document_opened', { p_document_id: documentId }))
    .then((res) => {
      const newerPending = pendingOpens.has(documentId) && pendingOpens.get(documentId) !== at;
      if (!newerPending) pendingOpens.delete(documentId);
      if (res?.error) { console.warn('[home] mark opened failed:', res.error.message); return; }
      const serverAt = Date.parse(res?.data || '');
      if (!serverAt || serverAt < (serverOpens.get(documentId) || 0)) return;
      serverOpens.set(documentId, serverAt);
      // A later open of the same document is still out: it will answer.
      if (!newerPending) emit({ documentId, at: serverAt, server: true });
    })
    .catch(() => { if (pendingOpens.get(documentId) === at) pendingOpens.delete(documentId); });
}

export async function loadHomeExtras(client, { tags, opened, shared }) {
  const [tagRes, openRes, sharedRes] = await Promise.all([
    tags ? client.from('document_tags').select('document_id, tag').order('created_at', { ascending: true }).limit(2000) : null,
    opened ? client.from('document_opens').select('document_id, opened_at').limit(5000) : null,
    shared ? client.rpc('my_shared_document_ids') : null,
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
export function useHomeExtras({ userId, tags = false, opened = false, shared = false, client = defaultClient } = {}) {
  const enabled = Boolean(userId && (tags || opened || shared) && client && isSupabaseAvailable());
  const [state, setState] = useState(() => (enabled ? readCache(userId) || EMPTY : EMPTY));
  const stateRef = useRef(state);
  stateRef.current = state;
  const tagWrites = useRef(0);
  const staleTags = useRef(false);
  const flushing = useRef(null);

  /* Send the label changes made offline, oldest first. Stops at the first
     one that still can't reach the server; one the server refuses (a
     document you lost access to) is dropped. */
  const flushPending = useCallback(() => {
    if (!enabled || !userId) return Promise.resolve();
    if (flushing.current) return flushing.current;
    flushing.current = (async () => {
      let ops = readPending(userId);
      while (ops.length) {
        const op = ops[0];
        const { error } = op.op === 'add'
          ? await client.from('document_tags').upsert(op.rows.map((row) => ({ user_id: userId, ...row })), { onConflict: 'user_id,document_id,tag', ignoreDuplicates: true })
          : await client.from('document_tags').delete().eq('user_id', userId).in('document_id', op.docIds).in('tag', op.tags);
        if (error && isOfflineWriteError(error)) break;
        if (error) console.warn('[home] a saved label change was refused:', error.message);
        ops = readPending(userId).slice(1);
        writePending(userId, ops);
      }
    })().finally(() => { flushing.current = null; });
    return flushing.current;
  }, [client, enabled, userId]);

  const commit = useCallback((next) => {
    stateRef.current = next;
    setState(next);
    if (userId) writeCache(userId, next);
  }, [userId]);

  const reload = useCallback(async () => {
    if (!enabled) return;
    try {
      // The Shared by me list loads on its own, so a slow answer never holds
      // the labels (and the cards that wait for them) back.
      const sharedLoad = shared
        ? loadHomeExtras(client, { shared: true })
          .then((got) => { if (got.sharedByMe) commit({ ...stateRef.current, sharedByMe: got.sharedByMe }); })
          .catch((error) => console.warn('[home] shared list load failed:', error?.message || error))
        : null;
      if (tags) await flushPending();
      const fresh = await loadHomeExtras(client, { tags, opened, shared: false });
      const cur = stateRef.current;
      // A document opened while the read was out (the server has not answered
      // yet) keeps its local time; every other time is the server's.
      let openedMap = fresh.opened || cur.opened;
      if (fresh.opened) {
        openedMap = new Map(fresh.opened);
        for (const [id, ms] of serverOpens) if ((openedMap.get(id) || 0) < ms) openedMap.set(id, ms);
        for (const [id, ms] of pendingOpens) if ((openedMap.get(id) || 0) < ms) openedMap.set(id, ms);
      }
      // While a tag write is out, the read may predate it: keep what is on
      // screen and read again once the writes are done.
      // Label changes still waiting to be sent stay on top of the server's.
      let nextTags = fresh.tags ? applyPendingTagOps(fresh.tags, readPending(userId)) : cur.tags;
      if (tagWrites.current > 0) { nextTags = cur.tags; staleTags.current = true; }
      commit({ tagsKnown: true, tags: nextTags, opened: openedMap, sharedByMe: cur.sharedByMe });
      await sharedLoad;
    } catch (error) {
      console.warn('[home] extras load failed:', error?.message || error);
      // Never hold the list on labels that can't load.
      if (!stateRef.current.tagsKnown) commit({ ...stateRef.current, tagsKnown: true });
    }
  }, [client, commit, enabled, flushPending, opened, shared, tags, userId]);

  useEffect(() => {
    if (!enabled) return undefined;
    setState(readCache(userId) || EMPTY);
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
      if (!documentId) return;
      const cur = stateRef.current;
      const next = new Map(cur.opened);
      next.set(documentId, at || Date.now());
      commit({ ...cur, opened: next });
    };
    window.addEventListener(OPENED_EVENT, onOpened);
    return () => window.removeEventListener(OPENED_EVENT, onOpened);
  }, [commit, enabled, opened]);

  /* Tag writes are counted so a reload that overlaps one cannot put back an
     older list (the read then waits for the last write). */
  const trackTagWrite = useCallback(async (write) => {
    tagWrites.current += 1;
    try {
      return await write();
    } finally {
      tagWrites.current -= 1;
      if (tagWrites.current === 0 && staleTags.current) { staleTags.current = false; reload(); }
    }
  }, [reload]);

  /* Add tags to one or many documents. Shown at once; a refused write (a
     document you lost access to) is taken back and reported. */
  const addTags = useCallback(async (docIds, newTags) => {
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
    commit({ ...cur, tags: map });
    if (readPending(userId).length) {
      // Earlier offline changes go first, so this one waits behind them.
      writePending(userId, [...readPending(userId), { op: 'add', rows: rows.map(({ document_id, tag }) => ({ document_id, tag })) }]);
      void flushPending();
      return 'queued';
    }
    const { error } = await trackTagWrite(() => client.from('document_tags').upsert(rows, { onConflict: 'user_id,document_id,tag', ignoreDuplicates: true }));
    if (error && isOfflineWriteError(error)) {
      writePending(userId, [...readPending(userId), { op: 'add', rows: rows.map(({ document_id, tag }) => ({ document_id, tag })) }]);
      return 'queued';
    }
    if (error) {
      console.warn('[home] add tag failed:', error.message);
      await reload();
      return false;
    }
    return true;
  }, [client, commit, enabled, flushPending, reload, trackTagWrite, userId]);

  const removeTag = useCallback(async (docIds, tag) => {
    if (!enabled || !docIds?.length || !tag) return true;
    const cur = stateRef.current;
    const map = new Map(cur.tags);
    const key = tag.toLowerCase();
    const exact = new Set();
    for (const id of docIds) {
      const list = map.get(id) || [];
      for (const t of list) if (t.toLowerCase() === key) exact.add(t);
      const left = list.filter((t) => t.toLowerCase() !== key);
      if (left.length) map.set(id, left); else map.delete(id);
    }
    commit({ ...cur, tags: map });
    const removeOp = { op: 'remove', docIds: [...docIds], tags: [...exact].length ? [...exact] : [tag] };
    if (readPending(userId).length) {
      writePending(userId, [...readPending(userId), removeOp]);
      void flushPending();
      return 'queued';
    }
    const { error } = await trackTagWrite(() => client.from('document_tags').delete().eq('user_id', userId).in('document_id', docIds).in('tag', removeOp.tags));
    if (error && isOfflineWriteError(error)) {
      writePending(userId, [...readPending(userId), removeOp]);
      return 'queued';
    }
    if (error) {
      console.warn('[home] remove tag failed:', error.message);
      await reload();
      return false;
    }
    return true;
  }, [client, commit, enabled, flushPending, reload, trackTagWrite, userId]);

  return { enabled, tagsKnown: Boolean(state.tagsKnown), tagsByDoc: state.tags, openedByDoc: state.opened, sharedByMeIds: state.sharedByMe, addTags, removeTag, reload };
}
