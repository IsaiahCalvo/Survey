/* Other people's Issue, Task and Photo saves, live (#2454, #2490).

   Survey's Issues/Tasks and Photos lists used to read the server only when
   they opened or the tab came back into view, so two people on one project
   saw each other's work only after a reload. They now listen to Supabase
   Realtime `postgres_changes` on their own tables, filtered to the open
   project (migration 20261212120000_project_lists_realtime.sql adds the three
   tables to the supabase_realtime publication; each table's SELECT policy
   still decides who hears a row).

   Kept light for a small database:
   - One channel per project and list, shared by every screen that shows it
     (the Photos tab reads Issues too, and two Photos views can be open).
   - INSERT and UPDATE are filtered by project_id on the server, so Realtime
     only checks row security for the people who have that project open.
   - DELETE cannot be filtered (Postgres sends only the key), so a delete
     only removes a row this screen already has.
   - The channel pauses while the browser tab is hidden (realtimePolicy.js);
     the lists already read again when the tab comes back. When a channel
     joins again after a drop, the list reads once to catch up.

   Pure: no React, no Supabase import, so the merge rules run under
   `node --test`. useProjectLive.js is the React side. */
import { createVisibilityGatedSubscription } from '../utils/realtimePolicy.js';

export const ITEM_LIVE_TABLES = Object.freeze(['project_items']);
export const PHOTO_LIVE_TABLES = Object.freeze(['project_photos', 'project_photo_links']);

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
   `isSaving(id, field)` is true while this screen still has its own save of
   that field out: that field keeps what this screen shows, so a remote save
   (or the echo of an older one of ours) never flickers over typing. A copy
   older than the one on screen (updated_at) is dropped. Columns Realtime left
   out (an unchanged large value) keep what is on screen. */
export function applyLiveItem(items, payload, { projectId, isSaving = () => false } = {}) {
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
  if (time(cur.updated_at) > time(row.updated_at)) return list;
  const next = { ...cur, ...row };
  for (const field of Object.keys(row)) if (isSaving(row.id, field)) next[field] = cur[field];
  const same = Object.keys(next).every((k) => next[k] === cur[k]
    || JSON.stringify(next[k]) === JSON.stringify(cur[k]));
  if (same) return list;
  const out = list.slice();
  out[at] = next;
  return out;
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
  const scope = tables.includes('project_items') ? 'items' : 'photos';
  return `project-live:${scope}:${projectId}:${random().toString(36).slice(2, 10)}`;
}

/**
 * Listen to one project's rows. `onChange(table, payload)` gets each
 * insert, update and delete; `onRejoin()` runs when the channel joins again
 * after it dropped (events may have been missed). Returns a stop function.
 */
export function acquireProjectLive({ client, projectId, tables, onChange, onRejoin, doc, random } = {}) {
  if (!projectId || !Array.isArray(tables) || !tables.length || typeof client?.channel !== 'function') {
    return () => {};
  }
  let byKey = registries.get(client);
  if (!byKey) { byKey = new Map(); registries.set(client, byKey); }
  const key = liveChannelKey(projectId, tables);
  let entry = byKey.get(key);
  if (!entry) {
    const listeners = new Set();
    const emit = (table, payload) => {
      for (const l of [...listeners]) { try { l.onChange?.(table, payload); } catch { /* one screen's own error */ } }
    };
    const rejoin = () => {
      for (const l of [...listeners]) { try { l.onRejoin?.(); } catch { /* one screen's own error */ } }
    };
    const gated = createVisibilityGatedSubscription({
      doc,
      random,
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
          // Links are only added and removed, never changed.
          if (table !== 'project_photo_links') on('UPDATE', true);
          on('DELETE', false);
        }
        let joined = false;
        let dropped = false;
        channel.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            if (joined && dropped) rejoin();
            joined = true;
            dropped = false;
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            dropped = true;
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
