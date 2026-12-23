/* Other people's Issue, Task and Photo saves, live (#2454, #2490).

   Survey's Issues/Tasks and Photos lists used to read the server only when
   they opened or the tab came back into view, so two people on one project
   saw each other's work only after a reload. They now listen to Supabase
   Realtime `postgres_changes` on their own tables, filtered to the open
   project (migration 20261214230000_project_lists_realtime.sql adds the three
   tables to the supabase_realtime publication; each table's SELECT policy
   still decides who hears a row).

   Kept light for a small database:
   - One channel per project and list, shared by every screen that shows it
     (the Photos tab reads Issues too, and two Photos views can be open).
   - INSERT and UPDATE are filtered by project_id on the server, so Realtime
     only checks row security for the people who have that project open.
   - DELETE cannot be filtered (Postgres sends only the key), so a delete
     only removes a row this screen already has.
   - The channel pauses while the browser tab is hidden (realtimePolicy.js).
     Any join after the first (after a drop, or after the hidden tab paused
     it) reads the list once to catch up. Changes that arrive during a full
     read (that one, or the hooks' own read when the tab comes back) are laid
     back on top of it (createLiveReplay).

   Pure: no React, no Supabase import, so the merge rules run under
   `node --test`. useProjectLive.js is the React side. */
import { createVisibilityGatedSubscription } from '../utils/realtimePolicy.js';
import { newerOrSame } from './projectItemsOutbox.js';

export const ITEM_LIVE_TABLES = Object.freeze(['project_items']);
export const PHOTO_LIVE_TABLES = Object.freeze(['project_photos', 'project_photo_links']);
/** Joined only while an Issue's or Task's details are open (#2551). */
export const COMMENT_LIVE_TABLES = Object.freeze(['project_item_comments']);

const isObj = (v) => Boolean(v) && typeof v === 'object';
const time = (v) => (v ? Date.parse(v) : NaN);

/** The event name, the new row and the old key of a postgres_changes payload. */
export function readLivePayload(payload) {
  const event = String(payload?.eventType || payload?.type || '').toUpperCase();
  return {
    event,
    row: isObj(payload?.new) && Object.keys(payload.new).length ? payload.new : null,
    old: isObj(payload?.old) ? payload.old : null,
  };
}

/* Issues and Tasks ------------------------------------------------------------
   `isSaving(id, field)` is true while this screen still has its own change of
   that field out (a save in flight, or a change waiting on this device in the
   outbox, projectItemsOutbox.js): that field keeps what this screen shows, so
   a remote save (or the echo of an older one of ours) never flickers over
   typing, and a waiting change is still what the list shows until it is sent
   (the send then finds any clash). Which copy wins is the outbox's one rule
   (newerOrSame on updated_at), checked against `known(id)`, the newest copy
   the server has given this screen (the hook's serverRef), else against the
   row on screen: an older copy is dropped. Columns Realtime left out (an
   unchanged large value) keep what is on screen. */
export function applyLiveItem(items, payload, { projectId, isSaving = () => false, known = null } = {}) {
  const list = Array.isArray(items) ? items : [];
  const { event, row, old } = readLivePayload(payload);
  if (event === 'DELETE') {
    const id = old?.id;
    if (!id || !list.some((i) => i?.id === id)) return list;
    return list.filter((i) => i?.id !== id);
  }
  if (event !== 'INSERT' && event !== 'UPDATE') return list;
  if (!row?.id || (projectId && row.project_id !== projectId)) return list;
  const at = list.findIndex((i) => i?.id === row.id);
  if (at < 0) return [row, ...list];
  const cur = list[at];
  if (!newerOrSame(row, (typeof known === 'function' && known(row.id)) || cur)) return list;
  const next = { ...cur, ...row };
  for (const field of Object.keys(row)) if (isSaving(row.id, field)) next[field] = cur[field];
  const same = Object.keys(next).every((k) => next[k] === cur[k]
    || JSON.stringify(next[k]) === JSON.stringify(cur[k]));
  if (same) return list;
  const out = list.slice();
  out[at] = next;
  return out;
}

/** The newest server copy of an item once a live change is in: what the
   hook keeps in serverRef, so list reads, sends and later edits (an outbox
   change's base) never go back behind a change heard live. Returns
   `undefined` to drop the item (deleted), the same `known` copy when the
   change is older or not this project's, else the merged copy. */
export function liveServerCopy(known, payload, { projectId } = {}) {
  const { event, row, old } = readLivePayload(payload);
  if (event === 'DELETE') return old?.id && known?.id === old.id ? undefined : known;
  if ((event !== 'INSERT' && event !== 'UPDATE') || !row?.id) return known;
  if (projectId && row.project_id !== projectId) return known;
  if (known && known.id !== row.id) return known;
  return newerOrSame(row, known) ? { ...(known || {}), ...row } : known;
}

/** True when this device has a change of `field` of item `id` waiting in the
   outbox (an edit's fields, or every field of an item made here). */
export function queuedField(ops, id, field) {
  return (ops || []).some((op) => op?.id === id
    && ((op.type === 'update' && op.patch && field in op.patch) || (op.type === 'create' && op.row && field in op.row)));
}

/** The id of the item whose remote copy `applyLiveItem` held back in part
   (a field this screen is still saving), else null. Once that save settles,
   apply the same payload again: if the remote save was the later one, its
   updated_at is still the newest and its value shows; if ours was later, our
   newer updated_at keeps ours. */
export function heldLiveItem(payload, isSaving = () => false) {
  const { event, row } = readLivePayload(payload);
  if ((event !== 'INSERT' && event !== 'UPDATE') || !row?.id) return null;
  return Object.keys(row).some((f) => isSaving(row.id, f)) ? row.id : null;
}

/* Catch-up reads ---------------------------------------------------------------
   A full read of the list is a snapshot: a live change that arrives while
   it is out is wiped when it lands. The list reads in full when the tab comes
   back into view (the hooks' own visibilitychange read) and after a channel
   joins again. The log keeps every change that arrives from a mark on, so it
   can be laid back on top once the read is in.

   Laying the log on top again is always safe: changes arrive in the order the
   database committed them, so the last one for a row is that row's newest
   state, and items also refuse a copy older than the one on screen. So a
   window stays open for a while after the mark (LIVE_SETTLE_MS) and the log
   is laid on top again at its end, which also covers a read that started
   before the mark and landed late. The log keeps nothing while no mark is
   open. */
export const LIVE_SETTLE_MS = 8000;

export function createLiveReplay({ max = 500 } = {}) {
  let seq = 0;
  let log = []; // { n, table, payload }
  const open = new Set(); // marks: { n }
  const trim = () => {
    let oldest = Infinity;
    for (const m of open) oldest = Math.min(oldest, m.n);
    log = log.filter((e) => e.n > oldest);
  };
  return {
    record(table, payload) {
      seq += 1;
      if (!open.size) return;
      log.push({ n: seq, table, payload });
      if (log.length > max) log = log.slice(-max);
    },
    /** A mark of its own every time, even with no change in between. */
    mark() {
      const m = { n: seq };
      open.add(m);
      return m;
    },
    /** What arrived after `mark`, oldest first. */
    since(m) {
      return log.filter((e) => e.n > m.n).map((e) => [e.table, e.payload]);
    },
    close(m) {
      if (open.delete(m)) trim();
    },
    get size() { return log.length; },
  };
}

/* Comments on one item, oldest first, as they are read. An unchanged list
   comes back as the same array. */
export function applyLiveComment(comments, payload, { itemId } = {}) {
  const list = Array.isArray(comments) ? comments : [];
  const { event, row, old } = readLivePayload(payload);
  if (event === 'DELETE') return old?.id && list.some((c) => c.id === old.id) ? list.filter((c) => c.id !== old.id) : list;
  if (event !== 'INSERT' || !row?.id || row.item_id !== itemId || list.some((c) => c.id === row.id)) return list;
  const at = list.findIndex((c) => time(c.created_at) > time(row.created_at));
  return at < 0 ? [...list, row] : [...list.slice(0, at), row, ...list.slice(at)];
}

/* Photos ---------------------------------------------------------------------
   Returns { photos, sign }: `sign` lists rows whose picture needs a (new)
   signed URL. An unchanged list comes back as the same array. */
export function applyLivePhoto(photos, payload, { projectId } = {}) {
  const list = Array.isArray(photos) ? photos : [];
  const same = { photos: list, sign: [] };
  const { event, row, old } = readLivePayload(payload);
  if (event === 'DELETE') {
    const id = old?.id;
    if (!id || !list.some((p) => p?.id === id)) return same;
    return { photos: list.filter((p) => p?.id !== id), sign: [] };
  }
  if (event !== 'INSERT' && event !== 'UPDATE') return same;
  if (!row?.id || (projectId && row.project_id !== projectId)) return same;
  const at = list.findIndex((p) => p?.id === row.id);
  if (at < 0) {
    // Newest first, as the list reads them.
    const t = time(row.created_at);
    let pos = list.findIndex((p) => !(time(p?.created_at) > t));
    if (pos < 0) pos = list.length;
    const next = list.slice();
    next.splice(pos, 0, row);
    return { photos: next, sign: [row] };
  }
  const cur = list[at];
  const merged = { ...cur, ...row };
  if (!Object.keys(merged).some((k) => merged[k] !== cur[k])) return same;
  const next = list.slice();
  next[at] = merged;
  const repaint = merged.marked_path !== cur.marked_path || merged.path !== cur.path;
  return { photos: next, sign: repaint ? [merged] : [] };
}

/* A markup save or clear has its answer. It is laid on the photo only
   while the photo on screen still shows the marked copy the save started
   from (`was`): a caption change heard meanwhile does not hold it back, and
   the old marked file the save deletes is never left on screen. If another
   marked copy is already on screen (someone else's, or this save's own echo),
   it stays: changes arrive in the order the database made them, so the ones
   still to come settle the row. Only the markup columns are taken from the
   answer, so a newer caption heard live is kept. */
export const MARKUP_FIELDS = Object.freeze(['marked_path', 'marked_by', 'marked_at']);

export function applySavedMarkup(photos, saved, { was = null } = {}) {
  const list = Array.isArray(photos) ? photos : [];
  if (!saved?.id) return list;
  const at = list.findIndex((p) => p?.id === saved.id);
  if (at < 0) return list;
  const cur = list[at];
  if ((cur.marked_path ?? null) !== (was ?? null)) return list;
  const next = { ...cur };
  for (const f of MARKUP_FIELDS) if (f in saved) next[f] = saved[f];
  if (MARKUP_FIELDS.every((f) => next[f] === cur[f])) return list;
  const out = list.slice();
  out[at] = next;
  return out;
}

/* Photo links (photo id + item id). A deleted photo takes its links along.
   An unchanged list comes back as the same array. */
export function applyLivePhotoLink(links, table, payload, { projectId } = {}) {
  const list = Array.isArray(links) ? links : [];
  const { event, row, old } = readLivePayload(payload);
  if (table === 'project_photos') {
    if (event !== 'DELETE' || !old?.id) return list;
    const kept = list.filter((l) => l.photo_id !== old.id);
    return kept.length === list.length ? list : kept;
  }
  if (table !== 'project_photo_links') return list;
  if (event === 'DELETE') {
    if (!old?.photo_id || !old?.item_id) return list;
    const kept = list.filter((l) => !(l.photo_id === old.photo_id && l.item_id === old.item_id));
    return kept.length === list.length ? list : kept;
  }
  if (event !== 'INSERT' || !row?.photo_id || !row?.item_id) return list;
  if (projectId && row.project_id !== projectId) return list;
  if (list.some((l) => l.photo_id === row.photo_id && l.item_id === row.item_id)) return list;
  return [...list, { photo_id: row.photo_id, item_id: row.item_id }];
}

/* The shared channel -----------------------------------------------------------
   One per Supabase client, project and table set. Each screen adds a
   listener; the last one to leave closes the channel. */
const registries = new WeakMap(); // client -> Map(key -> entry)

export function liveChannelKey(projectId, tables) {
  return `${[...tables].sort().join('+')}:${projectId}`;
}

/** Topic names are unique per join: supabase.channel(topic) hands back the
   same channel for a topic it already has, and a postgres_changes listener
   cannot be added to a channel that already joined. */
export function liveChannelTopic(projectId, tables, random = Math.random) {
  const scope = tables.includes('project_items') ? 'items' : tables.includes('project_item_comments') ? 'comments' : 'photos';
  return `project-live:${scope}:${projectId}:${random().toString(36).slice(2, 10)}`;
}

/**
 * Listen to one project's rows. `onChange(table, payload)` gets each
 * insert, update and delete; `onRejoin()` runs when the channel joins again
 * after it dropped (events may have been missed). Returns a stop function.
 */
export function acquireProjectLive({ client, projectId, tables, onChange, onRejoin, doc, random, hiddenGraceMs } = {}) {
  if (!projectId || !Array.isArray(tables) || !tables.length || typeof client?.channel !== 'function') {
    return () => {};
  }
  let byKey = registries.get(client);
  if (!byKey) { byKey = new Map(); registries.set(client, byKey); }
  const key = liveChannelKey(projectId, tables);
  let entry = byKey.get(key);
  if (!entry) {
    const listeners = new Set();
    // Any join after the first (a dropped channel coming back, or a new one
    // after the hidden tab paused it) may have missed changes.
    let everJoined = false;
    const emit = (table, payload) => {
      for (const l of [...listeners]) { try { l.onChange?.(table, payload); } catch { /* one screen's own error */ } }
    };
    const rejoin = () => {
      for (const l of [...listeners]) { try { l.onRejoin?.(); } catch { /* one screen's own error */ } }
    };
    const gated = createVisibilityGatedSubscription({
      doc,
      random,
      ...(hiddenGraceMs != null ? { hiddenGraceMs } : {}),
      subscribe: () => {
        let channel = client.channel(liveChannelTopic(projectId, tables, random));
        const filter = `project_id=eq.${projectId}`;
        for (const table of tables) {
          const on = (event, withFilter) => {
            channel = channel.on('postgres_changes', {
              event, schema: 'public', table, ...(withFilter ? { filter } : {}),
            }, (payload) => emit(table, payload));
          };
          on('INSERT', true);
          // Links and comments are only added and removed, never changed.
          if (table !== 'project_photo_links' && table !== 'project_item_comments') on('UPDATE', true);
          on('DELETE', false);
        }
        let up = false;
        channel.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            if (up) return;
            up = true;
            if (everJoined) rejoin();
            everJoined = true;
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            up = false;
          }
        });
        return () => {
          try { client.removeChannel?.(channel); } catch { /* best-effort teardown */ }
        };
      },
    });
    entry = { listeners, gated };
    byKey.set(key, entry);
  }
  const listener = { onChange, onRejoin };
  entry.listeners.add(listener);
  return () => {
    if (!entry.listeners.delete(listener)) return;
    if (entry.listeners.size === 0) {
      if (byKey.get(key) === entry) byKey.delete(key);
      entry.gated.dispose();
    }
  };
}
