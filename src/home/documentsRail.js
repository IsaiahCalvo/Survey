/* KAL-907 round 5 (audit S1): the rail's Documents row is the same on every
   Home page. Documents publishes what its fold shows (the views and their
   counts, the labels and theirs); Projects, Templates, Archive and Library
   draw that last copy, so the row keeps its count and chevron and the fold
   keeps its rows when you leave Documents. Before Documents has been shown
   in this visit, the counts come from the hub's own list and the labels
   kept on this device (homeLibraryData.js), so the row never draws bare.

   Picking a view or a label from another page asks Documents to open on it
   (requestDocumentsView); Documents takes the ask when it mounts. No React
   here but the hook, so node tests can import the rest. */
import { useSyncExternalStore } from 'react';
import { homeViewCounts, tagCounts } from './homeLibrary.js';

let snapshot = null;
let pending = null;
const listeners = new Set();

const emit = () => { for (const listener of listeners) listener(); };

/* What the Documents fold shows: { userId, views, counts, tags, tagsKnown }. */
export function publishDocumentsRail(next) {
  const value = next ? {
    userId: next.userId ?? null,
    views: Array.isArray(next.views) ? next.views : [],
    counts: next.counts || {},
    tags: next.tags ?? null,
    tagsKnown: next.tagsKnown !== false,
  } : null;
  if (sameRail(snapshot, value)) return;
  snapshot = value;
  emit();
}

function sameRail(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.userId !== b.userId || a.tagsKnown !== b.tagsKnown || a.views.join('|') !== b.views.join('|')) return false;
  const keys = new Set([...Object.keys(a.counts), ...Object.keys(b.counts)]);
  for (const key of keys) if (a.counts[key] !== b.counts[key]) return false;
  const tagKey = (tags) => (tags ? tags.map((row) => `${row.tag}:${row.count}`).join('|') : '\u0000');
  return tagKey(a.tags) === tagKey(b.tags);
}

export function readDocumentsRail() { return snapshot; }

export function subscribeDocumentsRail(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDocumentsRail() {
  return useSyncExternalStore(subscribeDocumentsRail, readDocumentsRail, readDocumentsRail);
}

/* The rail before Documents has published: the hub's documents and the
   labels / shared list kept on this device. `extras` = { tags: Map,
   sharedByMe: Set|null, tagsKnown } (null when none are kept). */
export function fallbackDocumentsRail({ documents = [], userId = null, views = [], tagsOn = false, extras = null, loading = false } = {}) {
  const counts = loading
    ? { all: null, 'shared-by-me': null, 'shared-with-me': null }
    : homeViewCounts(documents, { userId, sharedByMeIds: extras?.sharedByMe || null });
  const tags = tagsOn
    ? (extras?.tags ? tagCounts(extras.tags, documents.map((d) => d.id)) : [])
    : null;
  return { views, counts, tags, tagsKnown: Boolean(extras?.tagsKnown) && !loading };
}

/* A view or label picked from the rail on another page. */
export function requestDocumentsView(request) {
  pending = request && (request.view || request.tag) ? { view: request.view || 'all', tag: request.tag || null } : null;
}

export function peekDocumentsViewRequest() { return pending; }

export function clearDocumentsViewRequest(request) {
  if (!request || pending === request) pending = null;
}

/* Test hook: back to a fresh visit. */
export function resetDocumentsRail() {
  snapshot = null;
  pending = null;
  emit();
}
