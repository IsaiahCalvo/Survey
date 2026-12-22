// src/services/documentLockService.js
// KAL-49 — v1 minimum-viable document lock state.
//
// Three responsibilities:
//   1. fetchDocumentLockState(documentId)  -> { lockedAt, lockedBy, lockedLabel }
//   2. lockDocument(documentId, label?)    -> updated documents row
//   3. unlockDocument(documentId)          -> updated documents row
//
// Owner-only enforcement lives in the RPCs themselves (SECURITY DEFINER with a
// hand-rolled ownership check). The UI shows or hides the Lock / Unlock action
// based on the viewer's role; even if a non-owner reached the RPC it would
// return a 42501 error and the annotation RLS would still keep the document
// frozen. Never trust the client.

import { supabase } from '../supabaseClient.js';
import { isDeviceDocumentId } from './deviceFiles.js';
import { createVisibilityGatedSubscription } from '../utils/realtimePolicy.js';

export function createDocumentLockStateSequence(onChange) {
  let realtimeGeneration = 0;
  return {
    snapshot() {
      return realtimeGeneration;
    },
    applyInitial(generation, state) {
      if (generation !== realtimeGeneration) return false;
      onChange(state);
      return true;
    },
    applyRealtime(state) {
      realtimeGeneration += 1;
      onChange(state);
    },
  };
}

/**
 * Read the lock columns off a document by id. Returns nulls when the document
 * is missing or RLS denies the read — caller treats `lockedAt == null` as
 * "not locked" either way.
 *
 * @param {string|null|undefined} documentId
 * @returns {Promise<{ lockedAt: string|null, lockedBy: string|null, lockedLabel: string|null }>}
 */
export async function fetchDocumentLockState(documentId, client = supabase) {
  // A file opened with no account (services/deviceFiles.js) has no row to lock.
  if (!documentId || !client || isDeviceDocumentId(documentId)) {
    return { lockedAt: null, lockedBy: null, lockedLabel: null };
  }
  // Deliberately bypass documentMetadataResolver's 5s open-time cache. A
  // remote lock may have landed before this banner subscribed; an explicitly
  // fresh row read closes that missed-event window.
  const { data, error } = await client
    .from('documents')
    .select('locked_at, locked_by, locked_label')
    .eq('id', documentId)
    .maybeSingle();
  if (error || !data) {
    return { lockedAt: null, lockedBy: null, lockedLabel: null };
  }
  return {
    lockedAt: data.locked_at ?? null,
    lockedBy: data.locked_by ?? null,
    lockedLabel: data.locked_label ?? null,
  };
}

/**
 * Whether the document takes edits right now, read fresh. Unlike
 * fetchDocumentLockState, null when the row can't be read, so "no answer" is
 * never taken for "unlocked".
 *
 * @param {string|null|undefined} documentId
 * @returns {Promise<{ lockedAt: string|null, archivedAt: string|null }|null>}
 */
export async function readDocumentEditState(documentId, client = supabase) {
  if (!documentId || !client || isDeviceDocumentId(documentId)) return null;
  try {
    const { data, error } = await client
      .from('documents')
      .select('locked_at, user_archived_at')
      .eq('id', documentId)
      .maybeSingle();
    if (error || !data) return null;
    return { lockedAt: data.locked_at ?? null, archivedAt: data.user_archived_at ?? null };
  } catch {
    return null;
  }
}

/**
 * Subscribe to lock-column updates for one open document. The database/RLS
 * remains authoritative; this only closes the local UI window between a
 * remote owner locking the document and the next reload.
 *
 * @param {string|null|undefined} documentId
 * @param {(state: { lockedAt: string|null, lockedBy: string|null, lockedLabel: string|null }) => void} onChange
 * @param {object} [client]
 * @returns {() => void}
 */
export function subscribeDocumentLockState(documentId, onChange, client = supabase) {
  if (!documentId || isDeviceDocumentId(documentId)
    || typeof onChange !== 'function' || typeof client?.channel !== 'function') {
    return () => {};
  }
  let cancelled = false;
  const gatedSub = createVisibilityGatedSubscription({
    subscribe: () => {
      const channel = client
        .channel(`document-lock:${documentId}:${Math.random().toString(36).slice(2)}`)
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'documents',
          filter: `id=eq.${documentId}`,
        }, (payload) => {
          const row = payload?.new;
          if (!row || row.id !== documentId) return;
          onChange({
            lockedAt: row.locked_at ?? null,
            lockedBy: row.locked_by ?? null,
            lockedLabel: row.locked_label ?? null,
            // Only the owner still receives a row once it is archived (RLS), so
            // this reaches the owner's other windows (the viewer's live Archive
            // note); everyone else learns at their next refused edit.
            archivedAt: row.user_archived_at ?? null,
          });
        })
        .subscribe();

      return () => {
        try { client.removeChannel?.(channel); } catch { /* best-effort teardown */ }
      };
    },
    onResume: () => {
      if (cancelled || typeof client?.from !== 'function') return;
      Promise.resolve(
        client
          .from('documents')
          .select('locked_at, locked_by, locked_label, user_archived_at')
          .eq('id', documentId)
          .maybeSingle(),
      ).then(({ data, error } = {}) => {
        if (cancelled || error || !data) return;
        onChange({
          lockedAt: data.locked_at ?? null,
          lockedBy: data.locked_by ?? null,
          lockedLabel: data.locked_label ?? null,
          archivedAt: data.user_archived_at ?? null,
        });
      }).catch(() => {});
    },
  });

  return () => {
    cancelled = true;
    gatedSub.dispose();
  };
}

/**
 * Lock a document via the owner-only RPC.
 *
 * @param {string} documentId
 * @param {string|null} [label]
 * @returns {Promise<{ data: any|null, error: any|null }>}
 */
export async function lockDocument(documentId, label = null) {
  if (!documentId) {
    return { data: null, error: new Error('lockDocument: documentId required') };
  }
  const { data, error } = await supabase.rpc('kal49_lock_document', {
    doc_id: documentId,
    label,
  });
  return { data: data ?? null, error: error ?? null };
}

/**
 * Unlock a document via the owner-only RPC.
 *
 * @param {string} documentId
 * @returns {Promise<{ data: any|null, error: any|null }>}
 */
export async function unlockDocument(documentId) {
  if (!documentId) {
    return { data: null, error: new Error('unlockDocument: documentId required') };
  }
  const { data, error } = await supabase.rpc('kal49_unlock_document', {
    doc_id: documentId,
  });
  return { data: data ?? null, error: error ?? null };
}
