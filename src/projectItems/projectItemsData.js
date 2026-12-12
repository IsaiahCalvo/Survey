/* Data for Projects Issues and Tasks (projectItems.js has the rules). Reads
   and writes public.project_items and its events and comments (migration
   20261110172000_project_items.sql). Writes show at once and are taken back
   when the server refuses them. A save with no signal waits on this device
   (projectItemsOutbox.js) and goes when the signal is back. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase as defaultClient, isSupabaseAvailable } from '../supabaseClient';
import { duplicateFields } from './projectItems.js';
import {
  applyOutbox, flushOutbox, isWaitForSignalError, mergeSentRows, outboxKey, queueCreate, queueUpdate,
  readOutbox, safeStorage, settleOutbox, writeOutbox,
} from './projectItemsOutbox.js';

const ITEM_COLUMNS = 'id, project_id, kind, number, title, description, status, assignee_id, due_date, tags, links, created_by, created_at, updated_at, archived_at';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RETRY_MS = 30_000;
const KEEP_FAILED = 'This change could not be kept on this device.';

const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));
const deviceOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

// One send per queue at a time, shared by every screen showing the list (the
// Issues tab and the Photos tab both read it); each hears how it went.
const flushes = new Map(); // outbox key -> promise
const flushListeners = new Set(); // (key, result) => void
const flushGens = new Map(); // outbox key -> bumped after a send writes the cache
let syncing = 0; // screens that can show how a send went (onSyncResult)

export function useProjectItems({ projectId, userId = null, enabled = true, client = defaultClient, onSyncResult = null } = {}) {
  const live = Boolean(enabled && projectId && UUID_RE.test(String(projectId)) && client && isSupabaseAvailable());
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(live);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState([]); // this device's waiting work (outbox ops)
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const projectRef = useRef(projectId);
  projectRef.current = projectId;
  const key = outboxKey(projectId, userId);
  const keyRef = useRef(key);
  keyRef.current = key;
  const onSyncResultRef = useRef(onSyncResult);
  onSyncResultRef.current = onSyncResult;
  const keepTimerRef = useRef(null);
  const aliveRef = useRef(true);
  const storage = safeStorage();
  // Only a screen that can show how a send went (onSyncResult) sends and
  // keeps the list, so a clash is never settled where nobody sees it.
  const syncs = Boolean(onSyncResult);

  const reload = useCallback(async () => {
    if (!live) return;
    const forProject = projectId;
    const k = outboxKey(forProject, userId);
    const wait = flushes.get(k);
    if (wait) await wait;
    if (projectRef.current !== forProject) return;
    const gen = flushGens.get(k) || 0;
    try {
      const { data, error: err } = await client.from('project_items').select(ITEM_COLUMNS)
        .eq('project_id', forProject).order('number', { ascending: false }).limit(5000);
      if (projectRef.current !== forProject) return;
      if (err) { setError(err.message || 'load failed'); setLoading(false); return; }
      setError(null);
      const rows = (data || []).filter(Boolean);
      // A send that finished while this list read was in flight already wrote
      // the newer rows; this answer can be older than that write.
      if ((flushGens.get(k) || 0) !== gen) {
        const saved = readOutbox(storage, k);
        setItems(applyOutbox(saved.rows ?? rows, saved.ops));
        setLoading(false);
        return;
      }
      // Kept, so the list still opens with no signal.
      if (syncs) writeOutbox(storage, k, { rows });
      setItems(applyOutbox(rows, readOutbox(storage, k).ops));
      setLoading(false);
    } catch (err) {
      if (projectRef.current !== forProject) return;
      setError(err?.message || 'load failed');
      setLoading(false);
    }
  }, [client, live, projectId, storage, syncs, userId]);

  // Sends this device's waiting work. Every screen on the same queue hears
  // the result (flushListeners) and lays what came back over its list.
  const flush = useCallback(async () => {
    if (!live || !syncs) return null;
    const k = key;
    if (flushes.has(k)) return flushes.get(k);
    const run = (async () => {
      const { ops } = readOutbox(storage, k);
      if (!ops.length) return null;
      const result = await flushOutbox({ client, ops, columns: ITEM_COLUMNS });
      const now = readOutbox(storage, k);
      // A clash is handed to a screen that can offer "Keep mine". With none
      // listening, the clash stays in the queue instead of being dropped.
      const heard = syncing > 0;
      writeOutbox(storage, k, {
        ops: settleOutbox(now.ops, heard ? result : { ...result, conflicts: [] }),
        rows: mergeSentRows(now.rows, result),
      });
      flushGens.set(k, (flushGens.get(k) || 0) + 1);
      return result;
    })().catch(() => null).finally(() => { flushes.delete(k); });
    flushes.set(k, run);
    const result = await run;
    if (result) for (const fn of [...flushListeners]) { try { fn(k, result); } catch { /* one screen's own error */ } }
    return result;
  }, [client, key, live, storage, syncs]);

  useEffect(() => {
    const saved = readOutbox(storage, key);
    setPending(saved.ops);
    // The last list read on this device, with its waiting work, shows at
    // once (and is all there is with no signal).
    setItems(saved.rows || saved.ops.length ? applyOutbox(saved.rows, saved.ops) : []);
    if (!live) { setLoading(false); return undefined; }
    setLoading(!saved.rows);
    aliveRef.current = true;
    let stop = false;
    reload().then(() => { if (!stop) flush(); });
    const onVisible = () => { if (document.visibilityState === 'visible') reload().then(() => { if (!stop) flush(); }); };
    const onOnline = () => { flush(); };
    const onFlushed = (k, result) => {
      if (k !== keyRef.current) return;
      const ops = readOutbox(storage, k).ops;
      setPending(ops);
      const fresh = new Map([...result.sent, ...result.conflicts].filter((x) => x.item).map((x) => [x.item.id, x.item]));
      if (fresh.size) {
        setItems((cur) => {
          const have = new Set(cur.map((i) => i.id));
          const base = [...[...fresh.values()].filter((i) => !have.has(i.id)), ...cur.map((i) => fresh.get(i.id) || i)];
          return applyOutbox(base, ops.filter((op) => fresh.has(op.id)));
        });
      }
      // A refused change goes back to the server's copy.
      if (result.refused.length) reload();
      onSyncResultRef.current?.(result);
    };
    if (syncs) syncing += 1;
    flushListeners.add(onFlushed);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    // A save that failed with the device still online (a dropped request)
    // is tried again now and then, not only when the signal comes back.
    const timer = setInterval(() => {
      if (deviceOnline() && readOutbox(storage, key).ops.length) flush();
    }, RETRY_MS);
    return () => {
      stop = true;
      aliveRef.current = false;
      if (syncs) syncing -= 1;
      flushListeners.delete(onFlushed);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      clearInterval(timer);
      clearTimeout(keepTimerRef.current);
    };
  }, [flush, key, live, reload, storage, syncs]);

  // Keeps a save on this device. Returns false when storage refused it.
  const keepOps = useCallback((nextOps) => {
    if (!writeOutbox(storage, keyRef.current, { ops: nextOps })) return false;
    setPending(nextOps);
    // Sent soon if the failure was a dropped request rather than no signal.
    if (deviceOnline()) {
      clearTimeout(keepTimerRef.current);
      keepTimerRef.current = setTimeout(() => { if (aliveRef.current) flush(); }, 5_000);
    }
    return true;
  }, [flush, storage]);

  const create = useCallback(async (kind, fields = {}) => {
    if (!live) return { error: 'offline' };
    // The id is made here, so a retry of an insert whose answer was lost
    // lands on the same row.
    const row = { id: newId(), project_id: projectId, kind, title: '', ...fields };
    const keep = () => {
      const ops = queueCreate(readOutbox(storage, keyRef.current).ops, { ...row, created_by: userId });
      if (!keepOps(ops)) return { error: KEEP_FAILED };
      const local = applyOutbox([], ops.filter((op) => op.id === row.id))[0];
      setItems((cur) => [local, ...cur.filter((i) => i.id !== local.id)]);
      return { item: local, queued: true };
    };
    if (!deviceOnline()) return keep();
    let res;
    try {
      res = await client.from('project_items').insert(row).select(ITEM_COLUMNS).single();
    } catch (e) {
      res = { data: null, error: e };
    }
    const { data, error: err } = res || {};
    if (err) return isWaitForSignalError(err) ? keep() : { error: err.message || 'create failed' };
    setItems((cur) => [data, ...cur.filter((i) => i.id !== data.id)]);
    return { item: data };
  }, [client, keepOps, live, projectId, storage, userId]);

  // Each field remembers the newest save that touched it. A save that comes
  // back late only writes back the fields no newer save has touched, so
  // quick edits to the summary, status, assignee and so on never undo each
  // other on screen.
  const fieldSaves = useRef(new Map()); // `${id}:${field}` -> save number
  const saveSeq = useRef(0);
  const saveChains = useRef(new Map()); // item id -> the last save's promise
  // `patch` may be a function of the item as it stands now (with every
  // earlier unsaved change in it): two quick edits to one list, such as tags
  // or links, then build on each other instead of the later one writing the
  // earlier value back.
  const update = useCallback(async (id, patchArg) => {
    if (!live) return { error: 'offline' };
    const shown = itemsRef.current.find((i) => i.id === id);
    const patch = typeof patchArg === 'function' ? patchArg(shown || {}) : patchArg;
    if (!patch || !Object.keys(patch).length) return { error: null };
    const keep = (fields, from) => {
      const ops = queueUpdate(readOutbox(storage, keyRef.current).ops, { id, patch: fields, before: from });
      return keepOps(ops);
    };
    // With no signal, or with an earlier change to this item still waiting
    // (it goes first), the change waits on this device.
    if (!deviceOnline() || readOutbox(storage, keyRef.current).ops.some((op) => op.id === id)) {
      if (!keep(patch, shown)) return { error: KEEP_FAILED };
      itemsRef.current = itemsRef.current.map((i) => (i.id === id ? { ...i, ...patch } : i));
      setItems((cur) => cur.map((i) => (i.id === id ? { ...i, ...patch } : i)));
      return { item: itemsRef.current.find((i) => i.id === id) || null, queued: true };
    }
    const seq = ++saveSeq.current;
    const fields = Object.keys(patch);
    for (const f of fields) fieldSaves.current.set(`${id}:${f}`, seq);
    // The ref moves at once, so a second edit before the next render sees this one.
    itemsRef.current = itemsRef.current.map((i) => (i.id === id ? { ...i, ...patch } : i));
    setItems((cur) => cur.map((i) => (i.id === id ? { ...i, ...patch } : i)));
    // One item's saves go to the server one after another: two in flight at
    // once can land out of order, and the older list would win. The chain
    // resolves after this save has queued or landed, so the next save's
    // `before` is the last server copy, not an earlier unsaved value.
    let finish;
    const done = new Promise((resolve) => { finish = resolve; });
    const prior = saveChains.current.get(id) || Promise.resolve(null);
    saveChains.current.set(id, done);
    done.then(() => { if (saveChains.current.get(id) === done) saveChains.current.delete(id); });
    const chain = { data: null, error: null, before: shown };
    try {
      const priorRes = await prior;
      const from = priorRes?.data
        ? { ...(priorRes.before || shown), ...priorRes.data }
        : (priorRes?.before || shown);
      chain.before = from;
      let data = null;
      let err = null;
      let queuedNow = false;
      if (!deviceOnline() || readOutbox(storage, keyRef.current).ops.some((op) => op.id === id)) {
        queuedNow = true;
      } else {
        try {
          const res = await client.from('project_items').update(patch).eq('id', id).select(ITEM_COLUMNS).single();
          data = res?.data ?? null;
          err = res?.error ?? null;
        } catch (e) {
          data = null;
          err = e;
        }
      }
      chain.data = data;
      chain.error = err;
      const mine = fields.filter((f) => fieldSaves.current.get(`${id}:${f}`) === seq);
      for (const f of mine) fieldSaves.current.delete(`${id}:${f}`);
      // The request never reached the database (or a prior save queued this
      // item): the change stays on screen and waits on this device (only
      // fields no newer save has touched).
      if (queuedNow || (err && isWaitForSignalError(err))) {
        // A newer save owns every field this one touched: nothing to keep.
        if (!mine.length) {
          chain.data = null;
          chain.error = null;
          return { error: null };
        }
        const kept = Object.fromEntries(mine.map((f) => [f, patch[f]]));
        if (keep(kept, from)) {
          chain.data = null;
          chain.error = null;
          return { item: itemsRef.current.find((i) => i.id === id) || null, queued: true };
        }
        if (queuedNow) return { error: KEEP_FAILED };
      }
      if (err) {
        chain.data = null;
        if (from) {
          setItems((cur) => cur.map((i) => {
            if (i.id !== id) return i;
            const back = { ...i };
            for (const f of mine) back[f] = from[f];
            return back;
          }));
        }
        return { error: err.message || 'save failed' };
      }
      setItems((cur) => cur.map((i) => {
        if (i.id !== id) return i;
        // updated_at only moves forward: a slow, older save never rewinds it.
        const newer = !i.updated_at || (data.updated_at && Date.parse(data.updated_at) > Date.parse(i.updated_at));
        const next = { ...i, updated_at: newer ? data.updated_at : i.updated_at };
        for (const f of mine) next[f] = data[f];
        return next;
      }));
      return { item: data };
    } finally {
      finish(chain);
    }
  }, [client, keepOps, live, storage]);

  const setArchived = useCallback(async (ids, archived) => {
    if (!live || !ids?.length) return { error: null };
    const stamp = archived ? new Date().toISOString() : null;
    const before = new Map(itemsRef.current.filter((i) => ids.includes(i.id)).map((i) => [i.id, i]));
    setItems((cur) => cur.map((i) => (ids.includes(i.id) ? { ...i, archived_at: stamp } : i)));
    const { error: err } = await client.from('project_items').update({ archived_at: stamp }).in('id', ids);
    if (err) {
      setItems((cur) => cur.map((i) => before.get(i.id) || i));
      return { error: err.message || 'archive failed' };
    }
    return { error: null };
  }, [client, live]);

  const remove = useCallback(async (ids) => {
    if (!live || !ids?.length) return { error: null };
    const before = itemsRef.current;
    setItems((cur) => cur.filter((i) => !ids.includes(i.id)));
    const { data, error: err } = await client.from('project_items').delete().in('id', ids).select('id');
    if (err || (data || []).length !== ids.length) {
      setItems(before);
      await reload();
      return { error: err?.message || 'Only the project owner can delete, and only archived items.' };
    }
    return { error: null };
  }, [client, live, reload]);

  const duplicate = useCallback(async (item) => create(item.kind, duplicateFields(item)), [create]);

  return {
    live, items, loading, error, reload, create, update, remove, duplicate, pending, flush,
    archive: (ids) => setArchived(ids, true),
    unarchive: (ids) => setArchived(ids, false),
  };
}

export async function loadItemEvents(itemId, { client = defaultClient } = {}) {
  if (!client || !itemId) return { error: 'offline', events: [] };
  try {
    const { data, error } = await client.from('project_item_events')
      .select('id, actor_id, action, from_value, to_value, created_at')
      .eq('item_id', itemId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(200);
    return error ? { error: error.message, events: [] } : { events: (data || []).filter(Boolean) };
  } catch (err) {
    return { error: err?.message || 'load failed', events: [] };
  }
}

export async function loadItemComments(itemId, { client = defaultClient } = {}) {
  if (!client || !itemId) return { error: 'offline', comments: [] };
  try {
    const { data, error } = await client.from('project_item_comments')
      .select('id, author_id, body, created_at')
      .eq('item_id', itemId).order('created_at', { ascending: true }).limit(500);
    return error ? { error: error.message, comments: [] } : { comments: (data || []).filter(Boolean) };
  } catch (err) {
    return { error: err?.message || 'load failed', comments: [] };
  }
}

export async function addItemComment(itemId, body, { client = defaultClient } = {}) {
  if (!client || !itemId) return { error: 'offline' };
  try {
    const { data, error } = await client.from('project_item_comments')
      .insert({ item_id: itemId, body })
      .select('id, author_id, body, created_at').single();
    return error ? { error: error.message } : { comment: data };
  } catch (err) {
    return { error: err?.message || 'save failed' };
  }
}

export async function deleteItemComment(commentId, { client = defaultClient } = {}) {
  if (!client || !commentId) return { error: 'offline' };
  try {
    const { error } = await client.from('project_item_comments').delete().eq('id', commentId);
    return { error: error?.message || null };
  } catch (err) {
    return { error: err?.message || 'delete failed' };
  }
}

/* The newest comment of every item in a project, for the register's "Most
   recent comment" column. */
export async function loadLatestComments(projectId, { client = defaultClient } = {}) {
  const map = new Map();
  if (!client || !projectId) return map;
  try {
    const { data, error } = await client.from('project_item_comments')
      .select('item_id, body, created_at')
      .eq('project_id', projectId).order('created_at', { ascending: false }).limit(5000);
    if (!error) for (const row of data || []) if (row && !map.has(row.item_id)) map.set(row.item_id, row.body);
  } catch {
    /* return best-effort empty map */
  }
  return map;
}

/* "Assigned to you" email (Nightly 'item-assign-email'): ask the server to
   email the item's new assignee. The server reads who assigned whom from the
   item's activity log, so the request carries only the item id. Best effort:
   a failed send never blocks or undoes the assignment. */
export async function notifyItemAssignee(itemId, { client = defaultClient } = {}) {
  try {
    const origin = typeof window !== 'undefined' ? window.location.origin : undefined;
    const { data, error } = await client.functions.invoke('notify-comment-mentions', { body: { itemId, origin } });
    if (error) return { sent: 0, error: error.message || String(error) };
    return { sent: Number(data?.sent) || 0, reason: data?.reason || null };
  } catch (err) {
    return { sent: 0, error: err?.message || String(err) };
  }
}
