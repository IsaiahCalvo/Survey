import { inIdChunks } from '../utils/inIdChunks.js';
import { readProjectRows } from './projectItemPages.js';
/* Data for Projects Issues and Tasks (projectItems.js has the rules). Reads
   and writes public.project_items and its events and comments (migration
   20261110172000_project_items.sql). Writes show at once and are taken back
   when the server refuses them. A save with no signal waits on this device
   (projectItemsOutbox.js) and goes when the signal is back. */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ITEM_LIVE_TABLES, applyLiveItem, heldLiveItem, liveServerCopy, queuedField,
} from './projectLiveSync.js';
import { useProjectLive } from './useProjectLive.js';
import { supabase as defaultClient, isSupabaseAvailable } from '../supabaseClient';
import { duplicateFields } from './projectItems.js';
import { writeRefusedError } from '../lib/writeRefused.js';
import {
  applyOutbox, flushOutbox, isWaitForSignalError, mergeSentRows, newerOrSame, outboxKey, queueComment, queueCreate, queueUpdate,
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
const flushesDone = new Map(); // outbox key -> sends finished (a list read older than one is stale)
const syncScreens = new Map(); // outbox key -> mounted screens that show how a send went

// A permission change can leave an UPDATE or DELETE matching only part
// of a batch without returning an error. Confirm the requested IDs.
function confirmedIds(ids, data) {
  const affected = new Set(Array.isArray(data) ? data.map(row => row?.id) : []);
  return ids.filter(id => affected.has(id));
}

export function useProjectItems({ projectId, userId = null, enabled = true, client = defaultClient, onSyncResult = null } = {}) {
  const live = Boolean(enabled && projectId && UUID_RE.test(String(projectId)) && client && isSupabaseAvailable());
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(live);
  const [error, setError] = useState(null);
  const [pending, setPendingState] = useState([]); // this device's waiting work (outbox ops)
  // The same, at once (a live change can arrive before the next render), so
  // live changes need not read the whole saved queue back from storage.
  const pendingRef = useRef(pending);
  const setPending = useCallback((ops) => { pendingRef.current = ops; setPendingState(ops); }, []);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  // The newest copy of each item the server has given back: a change kept on
  // the device compares against it, never against another unsent change.
  const serverRef = useRef(new Map());
  const key = outboxKey(projectId, userId);
  const projectRef = useRef(projectId);
  projectRef.current = projectId;
  const keyRef = useRef(key);
  keyRef.current = key;
  const onSyncResultRef = useRef(onSyncResult);
  onSyncResultRef.current = onSyncResult;
  const storage = safeStorage();
  // Only a screen that can show how a send went (onSyncResult) sends and
  // keeps the list, so a clash is never settled where nobody sees it.
  const syncs = Boolean(onSyncResult);

  // While a paged read is in flight, a mutation may finish or start.
  // Keep those rows from the live list. Accept other rows from the server.
  const scope = useRef(null);
  const write = useCallback(async (ids, send, allowDetached = false) => {
    const owner = scope.current;
    // The delete timer or an archive Undo can fire after navigation.
    // Keep the original request and its result separate from the new list.
    if (!owner || owner.key !== key) {
      if (!allowDetached) return { error: { message: 'Project closed' }, stale: true };
      try { return { ...await send(), stale: true }; }
      catch (error) { return { error: error || new Error('Save failed'), stale: true }; }
    }
    const pending = new Set(ids);
    owner.writes.add(pending);
    for (const id of ids) owner.read?.add(id);
    try {
      const result = await send();
      if (scope.current !== owner) return { ...result, stale: true };
      if (result?.data?.id) owner.read?.add(result.data.id);
      return result;
    } catch (error) {
      return { error: error || new Error('Save failed'), stale: scope.current !== owner };
    } finally {
      owner.writes.delete(pending);
    }
  }, [key]);

  const reload = useCallback(async (again = 0) => {
    const owner = scope.current;
    if (!live || owner?.key !== key) return;
    const protectedIds = new Set();
    for (const pending of owner.writes) for (const id of pending) protectedIds.add(id);
    owner.read = protectedIds;
    const k = key;
    const sendsBefore = flushesDone.get(k) || 0;
    try {
      const { data, error: err } = await readProjectRows(() => client.from('project_items').select(ITEM_COLUMNS)
        .eq('project_id', projectId).order('number', { ascending: false }));
      if (scope.current !== owner || owner.read !== protectedIds) return;
      if (err) { setError(err.message || 'load failed'); setLoading(false); return; }
      // A send finished while this read was out: the read is older than what
      // the send brought back, so read again instead of showing it.
      if ((flushesDone.get(k) || 0) !== sendsBefore && again < 2) { await reload(again + 1); return; }
      setError(null);
      // An item never goes back in time, on screen or as the base a kept
      // change is compared with, even if this read is older than a save or
      // send that came back while it was out.
      const known = serverRef.current;
      const rows = [
        ...[...known.values()].filter(row => protectedIds.has(row.id)),
        ...data.filter(row => !protectedIds.has(row.id)).map(row =>
          newerOrSame(row, known.get(row.id)) ? row : known.get(row.id)),
      ];
      serverRef.current = new Map(rows.map((r) => [r.id, r]));
      // Kept, so the list still opens with no signal.
      if (syncs) writeOutbox(storage, k, { rows });
      const display = applyOutbox(rows, readOutbox(storage, k).ops);
      setItems(current => [
        ...current.filter(row => protectedIds.has(row.id)),
        ...display.filter(row => !protectedIds.has(row.id)),
      ]);
      setLoading(false);
    } catch (err) {
      if (scope.current !== owner || owner.read !== protectedIds) return;
      setError(err?.message || 'load failed');
      setLoading(false);
    }
  }, [client, key, live, projectId, storage, syncs]);

  // Sends this device's waiting work. Every screen on the same queue hears
  // the result (flushListeners) and lays what came back over its list.
  const flush = useCallback(async () => {
    if (!live || !syncs) return null;
    const k = key;
    if (flushes.has(k)) return flushes.get(k);
    // No screen to show a clash (it closed before a delayed retry): wait.
    if (!(syncScreens.get(k) > 0)) return null;
    const run = (async () => {
      const { ops } = readOutbox(storage, k);
      if (!ops.length) return null;
      const result = await flushOutbox({ client, ops, columns: ITEM_COLUMNS });
      // A clash stays queued if its screen closed meanwhile, so it is shown
      // (with Keep mine) next time instead of being settled unseen.
      const shown = syncScreens.get(k) > 0 ? result : { ...result, conflicts: [] };
      const now = readOutbox(storage, k);
      writeOutbox(storage, k, { ops: settleOutbox(now.ops, shown), rows: mergeSentRows(now.rows, result) });
      flushesDone.set(k, (flushesDone.get(k) || 0) + 1);
      return shown;
    })().catch(() => null).finally(() => { flushes.delete(k); });
    flushes.set(k, run);
    const result = await run;
    if (result) for (const fn of [...flushListeners]) { try { fn(k, result); } catch { /* one screen's own error */ } }
    return result;
  }, [client, key, live, storage, syncs]);

  useEffect(() => {
    const saved = live ? readOutbox(storage, key) : { ops: [], rows: null };
    setError(null);
    serverRef.current = new Map((saved.rows || []).map(row => [row.id, row]));
    setPending(saved.ops);
    // The last list read on this device, with its waiting work, shows at
    // once (and is all there is with no signal).
    setItems(saved.rows || saved.ops.length ? applyOutbox(saved.rows, saved.ops) : []);
    if (!live) { setLoading(false); return undefined; }
    scope.current = { key, read: null, writes: new Set() };
    setLoading(!saved.rows);
    if (syncs) syncScreens.set(key, (syncScreens.get(key) || 0) + 1);
    let stop = false;
    reload().then(() => { if (!stop) flush(); });
    const onVisible = () => { if (document.visibilityState === 'visible') { reload(); flush(); } };
    const onOnline = () => { flush(); };
    const onFlushed = (k, result) => {
      if (k !== keyRef.current) return;
      const ops = readOutbox(storage, k).ops;
      setPending(ops);
      const fresh = new Map([...result.sent, ...result.conflicts].filter((x) => x.item).map((x) => [x.item.id, x.item]));
      for (const [id, row] of fresh) {
        if (newerOrSame(row, serverRef.current.get(id))) serverRef.current.set(id, row);
        else fresh.set(id, serverRef.current.get(id)); // older than what is known: show the newer copy
      }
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
    flushListeners.add(onFlushed);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    // A save that failed with the device still online (a dropped request)
    // is tried again now and then, not only when the signal comes back.
    const timer = setInterval(() => {
      if (deviceOnline() && readOutbox(storage, key).ops.length) flush();
    }, RETRY_MS);
    return () => {
      scope.current = null;
      stop = true;
      if (syncs) syncScreens.set(key, Math.max(0, (syncScreens.get(key) || 0) - 1));
      flushListeners.delete(onFlushed);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      clearInterval(timer);
    };
  }, [flush, key, live, reload, setPending, storage, syncs]);

  // Keeps a save on this device. Returns false when storage refused it.
  const keepOps = useCallback((nextOps) => {
    if (scope.current?.key !== key || !writeOutbox(storage, key, { ops: nextOps })) return false;
    setPending(nextOps);
    // Sent soon if the failure was a dropped request rather than no signal.
    if (deviceOnline()) setTimeout(() => { flush(); }, 5_000);
    return true;
  }, [flush, key, setPending, storage]);

  const create = useCallback(async (kind, fields = {}) => {
    if (!live || scope.current?.key !== key) return { error: 'offline' };
    // The id is made here, so a retry of an insert whose answer was lost
    // lands on the same row.
    const row = { id: newId(), project_id: projectId, kind, title: '', ...fields };
    const keep = () => {
      const ops = queueCreate(readOutbox(storage, key).ops, { ...row, created_by: userId });
      if (!keepOps(ops)) return { error: KEEP_FAILED };
      const local = applyOutbox([], ops.filter((op) => op.id === row.id))[0];
      setItems((cur) => [local, ...cur.filter((i) => i.id !== local.id)]);
      return { item: local, queued: true };
    };
    if (!deviceOnline()) return keep();
    const res = await write([row.id], () => client.from('project_items').insert(row).select(ITEM_COLUMNS).single());
    if (res.stale) return { stale: true, error: 'Project closed' };
    const { data } = res;
    const err = writeRefusedError(res);
    if (err) return isWaitForSignalError(err) ? keep() : { error: err.message || 'create failed' };
    if (!data?.id) return { error: 'create failed' };
    serverRef.current.set(data.id, data);
    setItems((cur) => [data, ...cur.filter((i) => i.id !== data.id)]);
    return { item: data };
  }, [client, keepOps, key, live, projectId, storage, userId, write]);

  // Each field remembers the newest save that touched it. A save that comes
  // back late only writes back the fields no newer save has touched, so
  // quick edits to the summary, status, assignee and so on never undo each
  // other on screen.
  const fieldSaves = useRef(new Map()); // field -> newest request and last confirmed value
  const saveSeq = useRef(0);
  const saveChains = useRef(new Map()); // item id -> the last save's promise
  // `patch` may be a function of the item as it stands now (with every
  // earlier unsaved change in it): two quick edits to one list, such as tags
  // or links, then build on each other instead of the later one writing the
  // earlier value back.
  const update = useCallback(async (id, patchArg) => {
    if (!live || scope.current?.key !== key) return { error: 'offline' };
    const before = itemsRef.current.find((i) => i.id === id);
    const patch = typeof patchArg === 'function' ? patchArg(before || {}) : patchArg;
    if (!patch || !Object.keys(patch).length) return { error: null };
    // Each kept field's base is the server's last value, not an earlier
    // change of this device still under way (that would read as a clash).
    const keep = (fields) => {
      const from = serverRef.current.get(id) || before;
      const ops = queueUpdate(readOutbox(storage, key).ops, { id, patch: fields, before: from });
      return keepOps(ops);
    };
    // With no signal, or with an earlier change to this item still waiting
    // (it goes first), the change waits on this device.
    if (!deviceOnline() || readOutbox(storage, key).ops.some((op) => op.id === id)) {
      if (!keep(patch)) return { error: KEEP_FAILED };
      itemsRef.current = itemsRef.current.map((i) => (i.id === id ? { ...i, ...patch } : i));
      setItems((cur) => cur.map((i) => (i.id === id ? { ...i, ...patch } : i)));
      return { item: itemsRef.current.find((i) => i.id === id) || null, queued: true };
    }
    const seq = ++saveSeq.current;
    const fields = Object.keys(patch);
    const edits = new Map();
    for (const f of fields) {
      const key = `${id}:${f}`;
      const last = fieldSaves.current.get(key);
      const edit = last?.owner === scope.current ? last : { owner: scope.current, confirmed: before?.[f] };
      edit.seq = seq;
      fieldSaves.current.set(key, edit);
      edits.set(f, edit);
    }
    // The ref moves at once, so a second edit before the next render sees this one.
    itemsRef.current = itemsRef.current.map((i) => (i.id === id ? { ...i, ...patch } : i));
    setItems((cur) => cur.map((i) => (i.id === id ? { ...i, ...patch } : i)));
    // One item's saves go to the server one after another: two in flight at
    // once can land out of order, and the older list would win.
    const prior = saveChains.current.get(id) || Promise.resolve();
    const sent = write([id], () => prior.then(() => client.from('project_items').update(patch).eq('id', id).select(ITEM_COLUMNS).single()));
    const settled = sent.then(() => undefined, () => undefined);
    saveChains.current.set(id, settled);
    settled.then(() => { if (saveChains.current.get(id) === settled) saveChains.current.delete(id); });
    const answer = await sent;
    const { data, stale } = answer;
    const err = writeRefusedError(answer);
    if (!err && data?.id === id) for (const f of fields) edits.get(f).confirmed = data[f];
    const mine = fields.filter((f) => fieldSaves.current.get(`${id}:${f}`)?.seq === seq);
    for (const f of mine) fieldSaves.current.delete(`${id}:${f}`);
    if (stale) return { stale, error: 'Project closed' };
    // The request never reached the database: the change stays on screen
    // and waits on this device (only fields no newer save has touched).
    if (err && isWaitForSignalError(err)) {
      // A newer save owns every field this one touched: nothing to keep.
      if (!mine.length) return { error: null };
      const kept = Object.fromEntries(mine.map((f) => [f, patch[f]]));
      if (keep(kept)) return { item: itemsRef.current.find((i) => i.id === id) || null, queued: true };
    }
    if (err || data?.id !== id) {
      if (before) {
        setItems((cur) => cur.map((i) => {
          if (i.id !== id) return i;
          const back = { ...i };
          for (const f of mine) back[f] = edits.get(f).confirmed;
          return back;
        }));
      }
      return { error: err?.message || 'save failed' };
    }
    setItems((cur) => cur.map((i) => {
      if (i.id !== id) return i;
      // updated_at only moves forward: a slow, older save never rewinds it.
      const newer = !i.updated_at || (data.updated_at && Date.parse(data.updated_at) > Date.parse(i.updated_at));
      const next = { ...i, updated_at: newer ? data.updated_at : i.updated_at };
      for (const f of mine) next[f] = data[f];
      return next;
    }));
    if (newerOrSame(data, serverRef.current.get(id))) serverRef.current.set(id, data);
    return { item: data };
  }, [client, keepOps, key, live, storage, write]);

  const setArchived = useCallback(async (ids, archived) => {
    if (!live || !ids?.length) return { error: 'No items available', confirmed: [] };
    const stamp = archived ? new Date().toISOString() : null;
    const before = new Map(itemsRef.current.filter((i) => ids.includes(i.id)).map((i) => [i.id, i]));
    if (scope.current?.key === key) setItems((cur) => cur.map((i) => (ids.includes(i.id) ? { ...i, archived_at: stamp } : i)));
    const answer = await write(ids, () => inIdChunks(ids, (chunk) => client.from('project_items')
      .update({ archived_at: stamp }).in('id', chunk).select('id')), true);
    const { data, stale } = answer;
    const confirmed = confirmedIds(ids, data);
    if (!stale) for (const id of confirmed) {
      const row = serverRef.current.get(id);
      if (row) serverRef.current.set(id, { ...row, archived_at: stamp });
    }
    if (confirmed.length === ids.length) return { confirmed, stale, error: null };
    if (!stale) {
      for (const id of confirmed) before.delete(id);
      setItems((cur) => cur.map((i) => before.has(i.id) && i.archived_at === stamp ? { ...i, archived_at: before.get(i.id).archived_at } : i));
    }
    return { confirmed, stale, error: writeRefusedError(answer, { expected: ids.length })?.message || 'Some items are no longer available or your permissions changed.' };
  }, [client, key, live, write]);

  const remove = useCallback(async (ids) => {
    if (!live || !ids?.length) return { error: 'No items available' };
    const before = itemsRef.current;
    if (scope.current?.key === key) setItems((cur) => cur.filter((i) => !ids.includes(i.id)));
    const { data, error: err, stale } = await write(ids, () => inIdChunks(ids, (chunk) => client.from('project_items').delete().in('id', chunk).select('id')), true);
    const deleted = new Set(confirmedIds(ids, data));
    if (stale) return { stale, error: deleted.size !== ids.length ? err?.message || 'Delete failed' : null };
    for (const id of deleted) serverRef.current.delete(id);
    if (deleted.size !== ids.length) {
      setItems((current) => [...current, ...before.filter(row =>
        ids.includes(row.id) && !deleted.has(row.id) && !current.some(i => i.id === row.id))]);
      await reload();
      return { error: err?.message || 'Only the project owner can delete, and only archived items.' };
    }
    return { error: null };
  }, [client, key, live, write, reload]);

  // Other people's saves show live (projectLiveSync.js). Which copy wins is
  // the same rule as everywhere here: newerOrSame against serverRef, which
  // the live change then joins (so a list read or a send never goes back
  // behind it, and a change kept later takes it as its base). A field this
  // screen is still saving, or has waiting in the outbox, keeps what this
  // screen shows; a waiting change still goes to the server as it is and the
  // send finds any clash. Once a save in flight settles the same copy is
  // applied again, so a remote save that landed after ours still shows
  // (heldLiveItem).
  useProjectLive({
    client, projectId, enabled: live, tables: ITEM_LIVE_TABLES, reload,
    onChange: (_table, payload) => {
      const owner = scope.current;
      if (owner?.key !== key) return;
      const isSaving = (id, field) => fieldSaves.current.has(`${id}:${field}`)
        && fieldSaves.current.get(`${id}:${field}`).owner === owner;
      const known = (id) => serverRef.current.get(id);
      // The project open now: a late re-apply after a switch matches nothing.
      const apply = () => {
        if (scope.current !== owner) return;
        const keepMine = (id, field) => isSaving(id, field) || queuedField(pendingRef.current, id, field);
        setItems((cur) => applyLiveItem(cur, payload, { projectId: projectRef.current, isSaving: keepMine, known }));
      };
      apply();
      const id = payload?.new?.id || payload?.old?.id;
      if (id) {
        owner.read?.add(id);
        const next = liveServerCopy(serverRef.current.get(id), payload, { projectId: projectRef.current });
        if (next === undefined) serverRef.current.delete(id);
        else if (next) serverRef.current.set(id, next);
      }
      const held = heldLiveItem(payload, isSaving);
      if (held) (saveChains.current.get(held) || Promise.resolve()).then(() => setTimeout(apply, 0));
    },
  });

  // A comment written with no signal, or on an item still waiting to go,
  // waits on this device behind it (KAL-1018).
  const comment = useCallback(async (itemId, body) => {
    const id = newId();
    const keep = () => keepOps(queueComment(readOutbox(storage, key).ops, { id, itemId, body, authorId: userId }));
    if (!deviceOnline() || readOutbox(storage, key).ops.some((op) => op.id === itemId || op.itemId === itemId)) {
      return keep() ? { queued: true } : { error: KEEP_FAILED };
    }
    const res = await addItemComment(itemId, body, { client, id });
    if (res.error && isWaitForSignalError(res.cause) && keep()) return { queued: true };
    return res;
  }, [client, keepOps, key, storage, userId]);
  /** Takes a waiting comment back. False when it is not waiting (it went). */
  const dropComment = useCallback((id) => {
    const { ops } = readOutbox(storage, key);
    if (!ops.some((op) => op.type === 'comment' && op.id === id)) return false;
    return keepOps(ops.filter((op) => op.id !== id));
  }, [keepOps, key, storage]);

  const duplicate = useCallback(async (item) => create(item.kind, duplicateFields(item)), [create]);

  return {
    live, items, loading, error, reload, create, update, remove, duplicate, comment, dropComment, pending, flush,
    archive: (ids) => setArchived(ids, true),
    unarchive: (ids) => setArchived(ids, false),
  };
}

/** The item's pin on a drawing, or null: opening the drawing jumps to it. */
export async function findItemPin(itemId, documentId, { client = defaultClient } = {}) {
  try {
    const { data } = await client.from('mark_comments').select('id')
      .eq('project_item_id', itemId).eq('document_id', documentId).limit(1).maybeSingle();
    return data?.id || null;
  } catch {
    return null;
  }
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
    const { data, error } = await readProjectRows(() => client.from('project_item_comments')
      .select('id, author_id, body, created_at')
      .eq('item_id', itemId).order('created_at', { ascending: true }));
    return error ? { error: error.message, comments: [] } : { comments: (data || []).filter(Boolean) };
  } catch (err) {
    return { error: err?.message || 'load failed', comments: [] };
  }
}

export async function addItemComment(itemId, body, { client = defaultClient, id } = {}) {
  if (!client || !itemId) return { error: 'offline' };
  try {
    const { data, error } = await client.from('project_item_comments')
      .insert({ ...(id ? { id } : {}), item_id: itemId, body })
      .select('id, author_id, body, created_at').single();
    return error || !data?.id ? { error: error?.message || 'Comment not saved', cause: error } : { comment: data };
  } catch (err) {
    return { error: err?.message || 'save failed', cause: err };
  }
}

export async function deleteItemComment(commentId, { client = defaultClient } = {}) {
  if (!client || !commentId) return { error: 'offline' };
  try {
    const { data, error } = await client.from('project_item_comments').delete().eq('id', commentId).select('id');
    const refused = writeRefusedError({ data, error });
    if (refused || !confirmedIds([commentId], data).length) return { error: refused?.message || 'Comment not deleted' };
    return { error: null };
  } catch (err) {
    return { error: err?.message || 'delete failed' };
  }
}

/* The newest comment of every item in a project, for the register's "Most
   recent comment" column. */
export async function loadLatestComments(projectId, { client = defaultClient } = {}) {
  const map = new Map();
  if (!client || !projectId) return map;
  const { data, error } = await readProjectRows(() => client.from('project_item_comments')
    .select('id, item_id, body, created_at')
    .eq('project_id', projectId).order('created_at', { ascending: false }));
  if (error) throw new Error('Could not load the latest comments. Please retry the export.');
  for (const row of data) if (!map.has(row.item_id)) map.set(row.item_id, row.body);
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
